import { useEffect, useState } from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import { Segmented, cn } from '@teamhub/ui';
import { elementPeriods, scoreKey, score, type Counts, type Element, type Rules } from '../scoring';

/**
 * The +/- buttons for one alliance (used by the live scorer and by the rule editor's preview). Big targets so it works
 * with a thumb on a phone, on a tablet held at the field, or with a mouse.
 */
export function ScorePad({
  rules,
  counts,
  onTap,
  period,
  disabled,
  tone = 'red',
}: {
  rules: Rules;
  /** This alliance's counts (keys from scoreKey). */
  counts: Counts;
  /** delta for counters/fouls; value for toggles (0/1) and choices (option id, or null to clear). */
  onTap: (el: Element, key: string, change: { delta: number } | { value: number | string | null }) => void;
  /** The period the match is in; the tabs follow it unless the scorer picks another. */
  period?: string | null;
  disabled?: boolean;
  tone?: 'red' | 'blue';
}) {
  const playable = rules.periods;
  const [tab, setTab] = useState<string>(period ?? playable[0]?.id ?? '');
  useEffect(() => {
    if (period) setTab(period);
  }, [period]);
  const current = playable.find((p) => p.id === tab) ?? playable[0];
  const items = rules.elements.filter(
    (e) => e.kind !== 'penalty' && current && elementPeriods(rules, e).some((p) => p.id === current.id),
  );
  const fouls = rules.elements.filter((e) => e.kind === 'penalty');
  const b = score(rules, counts);
  if (!current) return <p className="text-[13px] text-muted">These rules have no match periods yet.</p>;
  return (
    // Columns follow the space the pad has (a phone, a tablet, or the editor's preview), not the window.
    <div className="@container space-y-3">
      {playable.length > 1 && (
        <Segmented
          value={current.id}
          onChange={setTab}
          options={playable.map((p) => ({ value: p.id, label: `${p.name} · ${b.byPeriod[p.id] ?? 0}` }))}
        />
      )}
      {!items.length && <p className="text-[13px] text-muted">Nothing scores in {current.name}.</p>}
      <div className="grid grid-cols-1 gap-2.5 @lg:grid-cols-2 @4xl:grid-cols-3">
        {items.map((el) => (
          <Item
            key={el.id}
            el={el}
            period={current.id}
            counts={counts}
            onTap={onTap}
            disabled={disabled}
            tone={tone}
          />
        ))}
      </div>
      {fouls.length > 0 && (
        <div>
          <h4 className="mb-1.5 mt-4 text-[12.5px] font-semibold uppercase tracking-wide text-muted">
            Fouls{' '}
            {rules.penaltyMode === 'opponent'
              ? '(points go to the other alliance)'
              : '(taken off this score)'}
          </h4>
          <div className="grid grid-cols-1 gap-2.5 @lg:grid-cols-2 @4xl:grid-cols-3">
            {fouls.map((el) => (
              <Item
                key={el.id}
                el={el}
                period={null}
                counts={counts}
                onTap={onTap}
                disabled={disabled}
                tone={tone}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Item({
  el,
  period,
  counts,
  onTap,
  disabled,
  tone,
}: {
  el: Element;
  period: string | null;
  counts: Counts;
  onTap: Parameters<typeof ScorePad>[0]['onTap'];
  disabled?: boolean;
  tone: 'red' | 'blue';
}) {
  const key = scoreKey(el.id, el.kind === 'penalty' ? null : period);
  const raw = counts[key];
  const n = typeof raw === 'number' ? raw : 0;
  const each = el.kind === 'penalty' ? (el.value ?? 0) : period ? (el.points?.[period] ?? 0) : 0;
  const accent = tone === 'red' ? 'bg-red-600 text-white' : 'bg-blue-600 text-white';
  if (el.kind === 'toggle') {
    const on = n > 0;
    return (
      <button
        type="button"
        disabled={disabled}
        aria-pressed={on}
        onClick={() => onTap(el, key, { value: on ? 0 : 1 })}
        className={cn(
          'flex min-h-20 items-center gap-3 rounded-lg border p-3 text-left transition-colors disabled:opacity-50',
          on ? 'border-transparent ' + accent : 'border-border bg-surface hover:bg-bg-subtle',
        )}
      >
        <span
          className={cn(
            'grid size-9 shrink-0 place-items-center rounded-md border-2',
            on ? 'border-white' : 'border-border',
          )}
        >
          {on && <Check className="size-6" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-tight">{el.label}</span>
          <span className={cn('block text-[12.5px]', on ? 'text-white/85' : 'text-muted')}>
            {el.hint ? `${el.hint} · ` : ''}
            {each} pts
          </span>
        </span>
      </button>
    );
  }
  if (el.kind === 'choice') {
    const picked = typeof raw === 'string' ? raw : null;
    return (
      <div className="rounded-lg border border-border bg-surface p-3 sm:col-span-2 xl:col-span-3">
        <p className="text-[15px] font-semibold leading-tight">{el.label}</p>
        {el.hint && <p className="text-[12.5px] text-muted">{el.hint}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          {(el.options ?? []).map((o) => (
            <button
              key={o.id}
              type="button"
              disabled={disabled}
              aria-pressed={picked === o.id}
              onClick={() => onTap(el, key, { value: picked === o.id ? null : o.id })}
              className={cn(
                'min-h-14 min-w-24 rounded-md border px-3 text-[14px] font-semibold disabled:opacity-50',
                picked === o.id ? 'border-transparent ' + accent : 'border-border hover:bg-bg-subtle',
              )}
            >
              {o.label}
              <span
                className={cn(
                  'block text-[12px] font-normal',
                  picked === o.id ? 'text-white/85' : 'text-muted',
                )}
              >
                {o.points} pts
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  const atMax = el.max != null && el.max > 0 && n >= el.max;
  return (
    <div
      className={cn(
        'flex min-h-20 items-center gap-2 rounded-lg border p-2 pl-3',
        el.kind === 'penalty' ? 'border-warning/40 bg-warning-soft' : 'border-border bg-surface',
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-tight">{el.label}</p>
        <p className="text-[12.5px] text-muted">
          {el.hint ? `${el.hint} · ` : ''}
          {each} {el.kind === 'penalty' ? 'per foul' : 'each'}
          {n > 0 && ` · ${n * each} pts`}
        </p>
      </div>
      <button
        type="button"
        aria-label={`Take one off ${el.label}`}
        disabled={disabled || n <= 0}
        onClick={() => onTap(el, key, { delta: -1 })}
        className="grid size-14 shrink-0 place-items-center rounded-md border border-border bg-bg-subtle active:scale-95 disabled:opacity-40"
      >
        <Minus className="size-6" />
      </button>
      <span className="tabular w-10 shrink-0 text-center text-[26px] font-bold" aria-live="polite">
        {n}
      </span>
      <button
        type="button"
        aria-label={`Add one to ${el.label}`}
        disabled={disabled || atMax}
        onClick={() => onTap(el, key, { delta: 1 })}
        className={cn(
          'grid size-14 shrink-0 place-items-center rounded-md active:scale-95 disabled:opacity-40',
          el.kind === 'penalty' ? 'bg-warning text-white' : accent,
        )}
      >
        <Plus className="size-7" />
      </button>
    </div>
  );
}
