import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, Eye, Minus, Pencil, Trash2, TrendingDown, TrendingUp, Trophy } from 'lucide-react';
import { Badge, Banner, Button, Card, CardHeader, DataTable, Dialog, EmptyState, FormRenderer, IconButton, Input, MiniBarChart, RelativeTime, Select, Sparkline, StatTile, cn, toast, useConfirm, useMediaQuery, type FieldDef, type FormValues } from '@teamhub/ui';
import { awardLabel, canWith, friendlyError, ftcscoutTeamUrl, ordinal, PersonName, useCan, useMe, useSupabase } from '@teamhub/sdk';
import { coverage, highlights, matchHistory, mean, stdev, trend } from '../insights';
import { CopyEntriesDialog } from './CopyEntries';
import type { EventContext } from './event';
import type { Entry, Template, useScoutingStats } from './stats';

const fmt = (v: unknown) => (v == null || v === '' ? '–' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : Array.isArray(v) ? v.join(', ') : String(v));

export function TrendIcon({ slope }: { slope: number | null }) {
  if (slope == null) return <span className="text-faint">–</span>;
  if (slope > 2) return <TrendingUp className="inline size-4 text-success" aria-label="Improving" />;
  if (slope < -2) return <TrendingDown className="inline size-4 text-danger" aria-label="Declining" />;
  return <Minus className="inline size-4 text-muted" aria-label="Steady" />;
}

export function Insights({ ctx, stats, onTeam, compare, setCompare }: { ctx: EventContext; stats: ReturnType<typeof useScoutingStats>; onTeam: (n: number) => void; compare: number[]; setCompare: (c: number[]) => void }) {
  const fields = stats.fields;
  const rows = useMemo(
    () =>
      ctx.teams.map((t) => {
        const h = matchHistory(ctx.matches, t.number).map((x) => x.score);
        return { t, h, avg: mean(h), sd: stdev(h), slope: trend(h), n: stats.scoutedCounts.get(t.number) ?? 0, score: stats.composite.get(t.number) ?? null };
      }),
    [ctx.teams, ctx.matches, stats],
  );
  const cov = coverage(ctx.teams.map((t) => t.number), stats.scoutedCounts, ctx.matches, ctx.ours[0]);
  const phone = useMediaQuery('(max-width: 639px)');
  const avgText = (n: number, f: FieldDef) => {
    const v = stats.teamAvg.get(n)?.[f.id];
    return v == null ? null : f.type === 'checkbox' ? `${Math.round(v * 100)}%` : v.toFixed(1);
  };
  const [copyOpen, setCopyOpen] = useState(false);
  const canScout = useCan('scouting.scout');
  const copiedFrom = [...new Set(stats.entries.map((e) => e.copied_from).filter((x): x is string => !!x))];
  const toggleCompare = (n: number) => setCompare(compare.includes(n) ? compare.filter((x) => x !== n) : [...compare, n].slice(-3));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label="Teams" value={ctx.teams.length} />
        <StatTile label="Matches played" value={`${ctx.matches.filter((m) => m.hasBeenPlayed).length}/${ctx.matches.length || '–'}`} />
        <StatTile label="Scouting entries" value={stats.entries.length} />
        <StatTile label="Teams not scouted" value={cov.unscouted.length} tone={cov.unscouted.length ? 'warning' : 'success'} />
      </div>
      {cov.unscouted.length > 0 && (
        <Card>
          <CardHeader icon={<Eye className="size-4" />} title="Scouting coverage" subtitle="Teams nobody has scouted yet: catch them in these matches" />
          <div className="space-y-2 px-4 pb-4 text-[13px]">
            {cov.upcoming.length > 0 ? (
              <ul className="space-y-1">
                {cov.upcoming.map((m) => (
                  <li key={m.label}>
                    <span className="font-semibold">{m.label}:</span> {m.teams.map((n) => `${n}${ctx.teams.find((t) => t.number === n)?.name ? ` (${ctx.teams.find((t) => t.number === n)!.name})` : ''}`).join(', ')}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">{cov.unscouted.join(', ')}</p>
            )}
          </div>
        </Card>
      )}
      {(canScout || copiedFrom.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
          {copiedFrom.length > 0 && <span>Includes scouting copied from {copiedFrom.join(', ')}.</span>}
          <span className="flex-1" />
          {canScout && (
            <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => setCopyOpen(true)}>
              Copy from another event
            </Button>
          )}
        </div>
      )}
      {copyOpen && <CopyEntriesDialog ctx={ctx} onClose={() => setCopyOpen(false)} />}
      {compare.length > 0 && <Compare ctx={ctx} stats={stats} teams={compare} onClear={() => setCompare([])} />}
      {phone ? (
        <PhoneTeamList rows={rows} ctx={ctx} stats={stats} onTeam={onTeam} compare={compare} toggleCompare={toggleCompare} avgText={avgText} />
      ) : (
      <DataTable
        rows={rows}
        keyOf={(r) => r.t.number}
        empty={<EmptyState title="No teams yet" body="Pick an event that's on FTCScout, or add its team list." />}
        columns={[
          {
            id: 'team',
            header: 'Team',
            sort: (r) => r.t.number,
            cell: (r) => (
              <button className={cn('text-left hover:underline', ctx.ours.includes(r.t.number) && 'text-accent')} onClick={() => onTeam(r.t.number)}>
                <span className="font-semibold">{r.t.number}</span> <span className="text-[12px] text-muted">{r.t.name}</span>
              </button>
            ),
          },
          { id: 'rank', header: 'Rank', align: 'right', sort: (r) => r.t.stats?.rank ?? 999, cell: (r) => r.t.stats?.rank ?? '–' },
          { id: 'opr', header: 'OPR', align: 'right', sort: (r) => r.t.stats?.opr?.totalPointsNp ?? -1, cell: (r) => r.t.stats?.opr?.totalPointsNp.toFixed(1) ?? '–' },
          { id: 'season', header: 'Season OPR', align: 'right', sort: (r) => r.t.season?.tot?.value ?? -1, cell: (r) => (r.t.season?.tot ? <span title={`World rank ${r.t.season.tot.rank}`}>{r.t.season.tot.value.toFixed(1)} <span className="text-[11px] text-faint">#{r.t.season.tot.rank}</span></span> : '–') },
          { id: 'cons', header: 'Consistency', align: 'right', sort: (r) => (r.sd == null ? 999 : r.sd), cell: (r) => (r.sd == null ? '–' : `±${r.sd.toFixed(0)}`) },
          { id: 'trend', header: 'Trend', align: 'center', sort: (r) => r.slope ?? 0, cell: (r) => <TrendIcon slope={r.slope} /> },
          ...fields.slice(0, 4).map((f) => ({
            id: f.id,
            // Questions can be long: keep the column narrow, full text on hover.
            header: (
              <span className="block max-w-[9rem] truncate" title={f.label}>
                {f.label}
              </span>
            ),
            align: 'right' as const,
            sort: (r: (typeof rows)[number]) => stats.teamAvg.get(r.t.number)?.[f.id] ?? -1,
            cell: (r: (typeof rows)[number]) => {
              const v = stats.teamAvg.get(r.t.number)?.[f.id];
              const e = stats.eventAvg[f.id];
              if (v == null) return <span className="text-faint">–</span>;
              return <span className={cn(e && v >= e * 1.25 && 'font-medium text-success', e && v <= e * 0.75 && 'text-danger')}>{f.type === 'checkbox' ? `${Math.round(v * 100)}%` : v.toFixed(1)}</span>;
            },
          })),
          { id: 'n', header: 'Scouted', align: 'right', sort: (r) => r.n, cell: (r) => (r.n ? r.n : <Badge tone="warning">0</Badge>) },
          { id: 'score', header: 'Pick score', align: 'right', sort: (r) => r.score ?? -99, cell: (r) => (r.score == null ? '–' : `${r.score > 0 ? '+' : ''}${r.score.toFixed(2)}`) },
          {
            id: 'cmp',
            header: '',
            cell: (r) => (
              <button className={cn('text-[12px] font-medium whitespace-nowrap', compare.includes(r.t.number) ? 'text-accent' : 'text-muted hover:text-fg')} onClick={() => toggleCompare(r.t.number)}>
                {compare.includes(r.t.number) ? <><Check className="inline size-3.5" aria-hidden /> Comparing</> : 'Compare'}
              </button>
            ),
          },
        ]}
      />
      )}
      <p className="text-[11.5px] text-faint">
        Consistency = spread of the team's alliance scores; trend = change per match through the event; green/red = 25% above/below the event average in your scouting; pick score combines OPR and every scouted number.
      </p>
    </div>
  );
}

type InsightRow = { t: EventContext['teams'][number]; avg: number | null; sd: number | null; slope: number | null; n: number; score: number | null };

/** Insights on a phone: one card per team, sorted by what you pick, instead of a 12-column table. */
function PhoneTeamList({
  rows,
  ctx,
  stats,
  onTeam,
  compare,
  toggleCompare,
  avgText,
}: {
  rows: InsightRow[];
  ctx: EventContext;
  stats: ReturnType<typeof useScoutingStats>;
  onTeam: (n: number) => void;
  compare: number[];
  toggleCompare: (n: number) => void;
  avgText: (n: number, f: FieldDef) => string | null;
}) {
  const [by, setBy] = useState('score');
  const key = (r: InsightRow): number => {
    if (by === 'rank') return -(r.t.stats?.rank ?? 999);
    if (by === 'opr') return r.t.stats?.opr?.totalPointsNp ?? -999;
    if (by === 'scouted') return -r.n;
    if (by === 'score') return r.score ?? -999;
    return stats.teamAvg.get(r.t.number)?.[by] ?? -999;
  };
  const sorted = [...rows].sort((a, b) => key(b) - key(a) || a.t.number - b.t.number);
  const shown = stats.fields.filter((f) => f.type !== 'text').slice(0, 4);
  if (!rows.length) return <EmptyState title="No teams yet" body="Pick an event that's on FTCScout, or add its team list." />;
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-[13px] text-muted">
        Sort by
        <Select value={by} onChange={(e) => setBy(e.target.value)} className="h-9 min-w-0 flex-1" aria-label="Sort teams by">
          <option value="score">Pick score</option>
          <option value="rank">Rank</option>
          <option value="opr">OPR</option>
          <option value="scouted">Fewest scouted</option>
          {stats.fields
            .filter((f) => f.type !== 'text')
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
        </Select>
      </label>
      <ul className="space-y-2">
        {sorted.map((r) => {
          const e = stats.eventAvg;
          return (
            <li key={r.t.number} className={cn('rounded-xl border border-border bg-surface p-3', ctx.ours.includes(r.t.number) && 'border-accent/60')}>
              <div className="flex items-start gap-2">
                <button className="min-w-0 flex-1 text-left" onClick={() => onTeam(r.t.number)}>
                  <span className={cn('font-semibold tabular', ctx.ours.includes(r.t.number) && 'text-accent')}>{r.t.number}</span>{' '}
                  <span className="text-[13px] text-muted">{r.t.name}</span>
                  <span className="mt-0.5 block text-[12.5px] text-muted">
                    {r.t.stats?.rank ? `Rank ${r.t.stats.rank}` : 'Not ranked'}
                    {r.t.stats?.opr && ` · OPR ${r.t.stats.opr.totalPointsNp.toFixed(1)}`}
                    {r.sd != null && ` · ±${r.sd.toFixed(0)}`} <TrendIcon slope={r.slope} />
                  </span>
                </button>
                <div className="shrink-0 text-right">
                  <p className={cn('tabular text-[15px] font-semibold', r.score != null && r.score > 0.5 && 'text-success', r.score != null && r.score < -0.5 && 'text-danger')}>
                    {r.score == null ? '–' : `${r.score > 0 ? '+' : ''}${r.score.toFixed(2)}`}
                  </p>
                  <p className="text-[11px] text-faint">pick score</p>
                </div>
              </div>
              {r.n > 0 ? (
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
                  {shown.map((f) => {
                    const v = stats.teamAvg.get(r.t.number)?.[f.id];
                    const ev = e[f.id];
                    return (
                      <div key={f.id} className="min-w-0">
                        <dt className="truncate text-muted" title={f.label}>
                          {f.label}
                        </dt>
                        <dd className={cn('tabular font-medium', v != null && ev && v >= ev * 1.25 && 'text-success', v != null && ev && v <= ev * 0.75 && 'text-danger')}>
                          {avgText(r.t.number, f) ?? '–'}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              ) : (
                <p className="mt-2 text-[12.5px] text-warning">Not scouted yet</p>
              )}
              <div className="mt-2 flex items-center gap-3 text-[12.5px]">
                <span className="text-muted">Scouted {r.n}×</span>
                <span className="flex-1" />
                <button className={cn('font-medium', compare.includes(r.t.number) ? 'text-accent' : 'text-muted')} onClick={() => toggleCompare(r.t.number)}>
                  {compare.includes(r.t.number) ? <><Check className="inline size-3.5" aria-hidden /> Comparing</> : 'Compare'}
                </button>
                <button className="font-medium text-accent" onClick={() => onTeam(r.t.number)}>
                  Details
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Compare({ ctx, stats, teams, onClear }: { ctx: EventContext; stats: ReturnType<typeof useScoutingStats>; teams: number[]; onClear: () => void }) {
  const t = (n: number) => ctx.teams.find((x) => x.number === n);
  const rows: [string, (n: number) => string][] = [
    ['Rank', (n) => String(t(n)?.stats?.rank ?? '–')],
    ['Record', (n) => (t(n)?.stats ? `${t(n)!.stats!.wins}-${t(n)!.stats!.losses}-${t(n)!.stats!.ties}` : '–')],
    ['Event OPR', (n) => t(n)?.stats?.opr?.totalPointsNp.toFixed(1) ?? '–'],
    ['Season OPR (world rank)', (n) => (t(n)?.season?.tot ? `${t(n)!.season!.tot!.value.toFixed(1)} (#${t(n)!.season!.tot!.rank})` : '–')],
    ['Avg alliance score', (n) => mean(matchHistory(ctx.matches, n).map((x) => x.score))?.toFixed(1) ?? '–'],
    ...stats.fields.map((f): [string, (n: number) => string] => [f.label, (n) => { const v = stats.teamAvg.get(n)?.[f.id]; return v == null ? '–' : f.type === 'checkbox' ? `${Math.round(v * 100)}%` : v.toFixed(1); }]),
    ['Pick score', (n) => stats.composite.get(n)?.toFixed(2) ?? '–'],
  ];
  return (
    <Card>
      <CardHeader title="Side by side" action={<button className="text-[12px] text-accent" onClick={onClear}>Clear</button>} />
      <div className="relative overflow-x-auto px-4 pb-4">
        <table className="w-full text-[13px]">
          <thead>
            <tr>
              <th />
              {teams.map((n) => (
                <th key={n} className="px-2 text-left align-bottom">
                  {n} <span className="block text-[12px] font-normal text-muted">{t(n)?.name}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(([label, get]) => (
              <tr key={label}>
                <td className="min-w-[8rem] py-1 pr-2 text-muted">{label}</td>
                {teams.map((n) => (
                  <td key={n} className="tabular whitespace-nowrap px-2">
                    {get(n)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Full team profile: FTCScout stats, match-by-match results, scouting vs event average, notes and pit data. */
export function TeamProfile({ n, ctx, stats, templates, onClose }: { n: number; ctx: EventContext; stats: ReturnType<typeof useScoutingStats>; templates: Template[]; onClose: () => void }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const t = ctx.teams.find((x) => x.number === n);
  const hist = matchHistory(ctx.matches, n);
  const hl = highlights(stats.fields, stats.teamAvg.get(n) ?? {}, stats.eventAvg);
  const entries = stats.byTeam.get(n) ?? [];
  const awards = ctx.awards.filter((a) => a.teamNumber === n);
  const upcoming = ctx.matches.filter((m) => !m.hasBeenPlayed && m.teams.some((x) => x.teamNumber === n)).sort((a, b) => a.id - b.id);
  const [editing, setEditing] = useState<{ e: Entry; fields: FieldDef[] } | null>(null);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`${n} ${t?.name ?? ''}`} description={[t?.city, t?.season?.tot && `Season OPR ${t.season.tot.value.toFixed(1)} · ${ordinal(t.season.tot.rank)} worldwide`].filter(Boolean).join(' · ')} size="xl">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="Rank" value={t?.stats?.rank ?? '–'} hint={t?.stats ? `${t.stats.rp?.toFixed(2) ?? '–'} RP` : undefined} />
          <StatTile label="Record" value={t?.stats ? `${t.stats.wins}-${t.stats.losses}-${t.stats.ties}` : '–'} />
          <StatTile label="OPR (no penalties)" value={t?.stats?.opr?.totalPointsNp.toFixed(1) ?? '–'} />
          <StatTile label="Avg alliance score" value={mean(hist.map((h) => h.score))?.toFixed(1) ?? '–'} hint={stdev(hist.map((h) => h.score)) != null ? `±${stdev(hist.map((h) => h.score))!.toFixed(0)} · ${trend(hist.map((h) => h.score))! > 0 ? 'improving' : 'not improving'}` : undefined} />
        </div>
        {awards.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {awards.map((a) => (
              <Badge key={a.type + a.placement} tone="warning">
                <Trophy className="inline size-3.5 text-warning" aria-hidden /> {awardLabel(a)}
              </Badge>
            ))}
          </div>
        )}
        {hist.length > 0 && (
          <Card>
            <CardHeader title="Match by match" subtitle="Alliance score (no penalties); green = won" />
            <div className="flex flex-wrap items-end gap-4 px-4 pb-4">
              <Sparkline values={hist.map((h) => h.score)} width={200} height={48} label="Alliance scores" />
              <ul className="flex flex-wrap gap-1.5 text-[12px]">
                {hist.map((h) => (
                  <li key={h.matchId} className={cn('rounded px-1.5 py-0.5', h.won ? 'bg-success-soft text-success' : h.won === false ? 'bg-danger-soft text-danger' : 'bg-bg-subtle')}>
                    {h.label} {h.score}–{h.opp}
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        )}
        {upcoming.length > 0 && (
          <p className="text-[13px] text-muted">
            Still to play: {upcoming.map((m) => (m.tournamentLevel === 'Quals' ? `Q${m.matchNum}` : m.description)).join(', ')}
          </p>
        )}
        {(hl.strengths.length > 0 || hl.weaknesses.length > 0) && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Card className="p-3 text-[13px]">
              <p className="mb-1 font-semibold text-success">Strengths</p>
              {hl.strengths.length ? hl.strengths.map((h) => <p key={h.fieldId}>{h.label}: {h.team.toFixed(1)} vs event {h.event.toFixed(1)} (+{Math.round((h.ratio - 1) * 100)}%)</p>) : <p className="text-faint">None stand out yet.</p>}
            </Card>
            <Card className="p-3 text-[13px]">
              <p className="mb-1 font-semibold text-danger">Weaknesses</p>
              {hl.weaknesses.length ? hl.weaknesses.map((h) => <p key={h.fieldId}>{h.label}: {h.team.toFixed(1)} vs event {h.event.toFixed(1)} ({Math.round((h.ratio - 1) * 100)}%)</p>) : <p className="text-faint">None stand out yet.</p>}
            </Card>
          </div>
        )}
        {stats.fields.length > 0 && Object.keys(stats.teamAvg.get(n) ?? {}).length > 0 && (
          <Card>
            <CardHeader title="Scouting vs event average" />
            <div className="grid grid-cols-1 gap-4 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-3">
              {stats.fields
                .filter((f) => stats.teamAvg.get(n)?.[f.id] != null)
                .map((f) => (
                  <div key={f.id}>
                    <p className="mb-1 text-[12.5px] font-medium">{f.label}</p>
                    <MiniBarChart
                      height={70}
                      data={[
                        { label: String(n), value: stats.teamAvg.get(n)![f.id], color: 'var(--accent)' },
                        { label: 'Event', value: stats.eventAvg[f.id] ?? 0, color: 'var(--border-strong)' },
                      ]}
                      format={(v) => (f.type === 'checkbox' ? `${Math.round(v * 100)}%` : v.toFixed(1))}
                    />
                  </div>
                ))}
            </div>
          </Card>
        )}
        <ScoutedAnswers entries={entries} templates={templates} upcoming={upcoming[0] ? (upcoming[0].tournamentLevel === 'Quals' ? `Q${upcoming[0].matchNum}` : 'soon') : null} />
        {entries.length > 0 && (
          <details className="rounded-lg border border-border">
            <summary className="cursor-pointer px-3 py-2 text-[13px] font-medium">Edit or delete an entry ({entries.length})</summary>
            <ul className="divide-y divide-border border-t border-border">
              {entries.map((e) => (
                <li key={e.id} className="flex items-center gap-2 px-3 py-1.5 text-[13px]">
                  <Badge>{e.kind === 'pit' ? 'Pit' : e.match_label ?? 'Match'}{e.copied_from ? ` · ${e.copied_from}` : ''}</Badge>
                  <span className="min-w-0 flex-1 truncate text-muted">
                    <PersonName id={e.scout} /> · <RelativeTime date={e.created_at} />
                  </span>
                  {(e.scout === me.id || canWith(me, 'scouting.delete_entries')) && (
                    <>
                      <IconButton label="Edit entry" size="sm" onClick={() => setEditing({ e, fields: templates.find((x) => x.id === e.template_id)?.fields ?? [] })}>
                        <Pencil className="size-3.5" />
                      </IconButton>
                      <IconButton
                        label="Delete entry"
                        size="sm"
                        onClick={async () => {
                          if (!(await confirm({ title: 'Delete this entry?', danger: true, confirmLabel: 'Delete' }))) return;
                          await sb.from('sct_entries').delete().eq('id', e.id);
                          qc.invalidateQueries({ queryKey: ['scouting', 'entries'] });
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </IconButton>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
        <a href={ftcscoutTeamUrl(n)} target="_blank" rel="noreferrer" className="text-[12.5px] text-accent hover:underline">
          Full history on FTCScout <ExternalLink className="inline size-3" aria-hidden />
        </a>
      </div>
      {editing && <EditEntry entry={editing.e} fields={editing.fields} onClose={() => setEditing(null)} />}
    </Dialog>
  );
}

/**
 * Everything scouts wrote about one team, laid out for reading on a phone: each question once with its answer in every
 * scouted match (and the average), all written notes together, and the pit interview with each answer under its question.
 */
function ScoutedAnswers({ entries, templates, upcoming }: { entries: Entry[]; templates: Template[]; upcoming: string | null }) {
  const fieldsOf = (e: Entry) => templates.find((x) => x.id === e.template_id)?.fields ?? [];
  // Matches copied from an earlier event first, then this event's, each in match order.
  const matchEntries = entries.filter((e) => e.kind === 'match').sort((a, b) => Number(!a.copied_from) - Number(!b.copied_from) || matchNo(a) - matchNo(b));
  const pitEntries = entries.filter((e) => e.kind === 'pit');
  const fields: FieldDef[] = [];
  for (const e of matchEntries) for (const f of fieldsOf(e)) if (!fields.some((x) => x.id === f.id)) fields.push(f);
  const notes = entries.flatMap((e) =>
    fieldsOf(e)
      .filter((f) => f.type === 'text' && typeof e.data[f.id] === 'string' && (e.data[f.id] as string).trim())
      .map((f) => ({ e, f, text: (e.data[f.id] as string).trim() })),
  );
  const textCount = new Set(notes.map((x) => x.f.id)).size;
  const copiedHere = [...new Set(entries.map((e) => e.copied_from).filter((x): x is string => !!x))];
  if (!entries.length)
    return <Banner tone="info">Nobody has scouted this team yet{upcoming ? `. They play ${upcoming}` : ''}.</Banner>;
  return (
    <>
      {matchEntries.length > 0 && fields.some((f) => f.type !== 'text') && (
        <Card>
          <CardHeader
            title="Scouted, match by match"
            subtitle={`${matchEntries.length} match${matchEntries.length === 1 ? '' : 'es'}${copiedHere.length ? ` · * = at ${copiedHere.join(', ')}` : ''}`}
          />
          <div className="grid grid-cols-1 gap-x-6 gap-y-3 px-4 pb-4 sm:grid-cols-2">
            {fields
              .filter((f) => f.type !== 'text')
              .map((f) => {
                const vals = matchEntries.map((e) => ({ e, v: e.data[f.id] })).filter((x) => x.v != null && x.v !== '');
                const nums = vals.map((x) => (typeof x.v === 'boolean' ? (x.v ? 1 : 0) : typeof x.v === 'number' ? x.v : null)).filter((x): x is number => x != null);
                const avg = nums.length > 1 ? mean(nums) : null;
                return (
                  <div key={f.id} className="min-w-0 text-[13px]">
                    <p className="text-[12.5px] text-muted">{f.label}</p>
                    <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      {vals.length ? (
                        vals.map(({ e, v }) => (
                          <span key={e.id} className="whitespace-nowrap">
                            <span className="text-[11.5px] text-faint" title={e.copied_from ? `${e.match_label} at ${e.copied_from}` : undefined}>
                              {e.match_label ?? '?'}
                              {e.copied_from && <sup className="ml-px">*</sup>}
                            </span>{' '}
                            <span className={cn('font-medium tabular', e.copied_from && 'italic')}>{fmt(v)}</span>
                          </span>
                        ))
                      ) : (
                        <span className="text-faint">–</span>
                      )}
                      {avg != null && (
                        <span className="whitespace-nowrap text-[12px] text-muted">
                          avg {f.type === 'checkbox' ? `${Math.round(avg * 100)}%` : avg.toFixed(1)}
                        </span>
                      )}
                    </p>
                  </div>
                );
              })}
          </div>
        </Card>
      )}
      {notes.length > 0 && (
        <Card>
          <CardHeader title="Notes" subtitle="What scouts wrote, newest first" />
          <ul className="space-y-2.5 px-4 pb-4 text-[13.5px]">
            {[...notes].reverse().map(({ e, f, text }) => (
              <li key={e.id + f.id} className="min-w-0">
                <p className="text-[12px] text-muted">
                  <Badge>{e.kind === 'pit' ? 'Pit' : e.match_label ?? 'Match'}{e.copied_from ? ` · ${e.copied_from}` : ''}</Badge> <PersonName id={e.scout} />
                  {textCount > 1 && <> · {f.label}</>}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap break-words">{text}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {pitEntries.map((e) => {
        const shown = fieldsOf(e).filter((f) => f.type !== 'text');
        if (!shown.length) return null;
        return (
          <Card key={e.id}>
            <CardHeader title="Pit interview" subtitle={<><PersonName id={e.scout} /> · <RelativeTime date={e.created_at} />{e.copied_from && <> · from {e.copied_from}</>}</>} />
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 px-4 pb-4 text-[13.5px] sm:grid-cols-2">
              {shown.map((f) => (
                <div key={f.id} className="min-w-0">
                  <dt className="text-[12.5px] text-muted">{f.label}</dt>
                  <dd className="break-words font-medium">{fmt(e.data[f.id])}</dd>
                </div>
              ))}
            </dl>
          </Card>
        );
      })}
    </>
  );
}

const matchNo = (e: Entry) => Number(/^Q(\d+)$/i.exec(e.match_label ?? '')?.[1] ?? 9999);

/** Fix a submitted scouting answer (the scout who entered it, or people who can delete entries). */
function EditEntry({ entry, fields, onClose }: { entry: Entry; fields: FieldDef[]; onClose: () => void }) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const [values, setValues] = useState<FormValues>(entry.data);
  const [match, setMatch] = useState(entry.match_label ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await sb.from('sct_entries').update({ data: values, match_label: entry.kind === 'match' ? match.trim().toUpperCase() || null : null }).eq('id', entry.id);
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success('Entry updated');
    qc.invalidateQueries({ queryKey: ['scouting', 'entries'] });
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Edit ${entry.kind === 'pit' ? 'pit' : 'match'} entry for #${entry.team_number}`} size="lg" footer={<Button variant="primary" loading={busy} onClick={save}>Save changes</Button>}>
      <div className="space-y-4">
        {entry.kind === 'match' && (
          <label className="block space-y-1">
            <span className="text-[13px] font-medium">Match</span>
            <Input className="w-32" value={match} maxLength={20} onChange={(e) => setMatch(e.target.value.toUpperCase())} />
          </label>
        )}
        {fields.length ? <FormRenderer fields={fields} values={values} onChange={setValues} /> : <p className="text-[13px] text-muted">This entry's form was deleted, so its answers can't be edited.</p>}
      </div>
    </Dialog>
  );
}
