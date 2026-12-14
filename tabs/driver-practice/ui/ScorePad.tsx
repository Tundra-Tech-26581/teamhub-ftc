import { useEffect, useState } from 'react';
import { Check, Hourglass, Minus, Plus } from 'lucide-react';
import { Segmented, cn } from '@teamhub/ui';
import {
  elementPeriods,
  isEndScored,
  scoreKey,
  score,
  type Counts,
  type Element,
  type Rules,
} from '../scoring';

/** The tab that lists everything counted once the match is over. */
export const FINAL_TAB = '__final';

/**
 * The +/- buttons for one alliance (used by the live scorer and by the rule editor's preview). Big targets so it works
 * with a thumb on a phone, on a tablet held at the field, or with a mouse.
 *
 * Items marked "count at the end" (pieces at rest, parking) sit in their own section of each period, highlighted once
 * that period is over, and together on an "After the match" tab.
 */
export function ScorePad({
  rules,
  counts,
  onTap,
  period,
  settled = [],
  disabled,
  tone = 'red',
}: {
  rules: Rules;
  /** This alliance's counts (keys from scoreKey). */
  counts: Counts;
  /** delta for counters/fouls; value for toggles (0/1) and choices (option id, or null to clear). */
  onTap: (el: Element, key: string, change: { delta: number } | { value: number | string | null }) => void;
  /** The period the match is in (or FINAL_TAB once it's over); the tabs follow it unless the scorer picks another. */
  period?: string | null;
  /** Periods that are over: their end-of-period items are ready to count. */
  settled?: string[];
  disabled?: boolean;
  tone?: 'red' | 'blue';
}) {
  const playable = rules.periods;
  const hasEnd = rules.elements.some((e) => isEndScored(e) && elementPeriods(rules, e).length);
  const [tab, setTab] = useState<string>(period ?? playable[0]?.id ?? '');
  useEffect(() => {
    if (period) setTab(period);
  }, [period]);
  const b = score(rules, counts);
  const fouls = rules.elements.filter((e) => e.kind === 'penalty');
  if (!playable.length)
    return <p className="text-[13px] text-muted">These rules have no match periods yet.</p>;
  const final = tab === FINAL_TAB && hasEnd;
  const current = playable.find((p) => p.id === tab) ?? playable[0];
  const grid = 'grid grid-cols-1 gap-2.5 @lg:grid-cols-2 @4xl:grid-cols-3';
  const list = (els: Element[], pid: string | null) => (
    <div className={grid}>
      {els.map((el) => (
        <Item
          key={`${el.id}@${pid}`}
          el={el}
          period={pid}
          counts={counts}
          onTap={onTap}
          disabled={disabled}
          tone={tone}
        />
      ))}
    </div>
  );
  const inPeriod = (pid: string) =>
    rules.elements.filter((e) => e.kind !== 'penalty' && elementPeriods(rules, e).some((p) => p.id === pid));
  const live = inPeriod(current.id).filter((e) => !isEndScored(e));
  const atEnd = inPeriod(current.id).filter(isEndScored);
  const ready = settled.includes(current.id);
  return (
    // Columns follow the space the pad has (a phone, a tablet, or the editor's preview), not the window.
    <div className="@container space-y-3">
      {(playable.length > 1 || hasEnd) && (
        <Segmented
          value={final ? FINAL_TAB : current.id}
          onChange={setTab}
          options={[
            ...playable.map((p) => ({ value: p.id, label: `${p.name} · ${b.byPeriod[p.id] ?? 0}` })),
            ...(hasEnd ? [{ value: FINAL_TAB, label: 'After the match' }] : []),
          ]}
        />
      )}
      {final ? (
        <>
          <p className="rounded-md bg-accent-soft px-3 py-2 text-[13.5px] text-accent">
            Wait until every robot and piece has stopped moving, then count these like the referees do.
          </p>
          {playable.map((p) => {
            const els = inPeriod(p.id).filter(isEndScored);
            return els.length ? (
              <div key={p.id}>
                <h4 className="mb-1.5 text-[12.5px] font-semibold uppercase tracking-wide text-muted">
                  {p.name}
                </h4>
                {list(els, p.id)}
              </div>
            ) : null;
          })}
        </>
      ) : (
        <>
          {!live.length && !atEnd.length && (
            <p className="text-[13px] text-muted">Nothing scores in {current.name}.</p>
          )}
          {list(live, current.id)}
          {atEnd.length > 0 && (
            <div
              className={cn(
                'rounded-lg border p-2.5 transition-colors',
                ready ? 'border-accent bg-accent-soft' : 'border-dashed border-border',
              )}
            >
              <h4
                className={cn(
                  'mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold uppercase tracking-wide',
                  ready ? 'text-accent' : 'text-muted',
                )}
              >
                <Hourglass className="size-3.5" />
                {ready ? `${current.name} is over: count these now` : `Count when ${current.name} ends`}
              </h4>
              <div className={cn(!ready && 'opacity-70')}>{list(atEnd, current.id)}</div>
            </div>
          )}
        </>
      )}
      {fouls.length > 0 && (
        <div>
          <h4 className="mb-1.5 mt-4 text-[12.5px] font-semibold uppercase tracking-wide text-muted">
            Fouls{' '}
            {rules.penaltyMode === 'opponent'
              ? '(points go to the other alliance)'
              : '(taken off this score)'}
          </h4>
          {list(fouls, null)}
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
