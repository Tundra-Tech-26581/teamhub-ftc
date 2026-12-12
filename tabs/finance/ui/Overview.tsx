import { Banknote, CircleAlert, Clock, HandCoins, Landmark, PiggyBank, RefreshCw } from 'lucide-react';
import { Banner, Button, Card, EmptyState, Meter, RelativeTime, Select, Spinner } from '@teamhub/ui';
import { ModulePurpose, useCan } from '@teamhub/sdk';
import { money, useOverview, type Overview } from './data';

type Tab = 'overview' | 'transactions' | 'owed' | 'setup';

const ICON = { hcb: PiggyBank, bank: Landmark, cash: Banknote };

/** Seasons to look at: this one and the three before it. */
function seasonsAround(current: string): string[] {
  const y = Number(current.slice(0, 4)) || new Date().getFullYear();
  return [0, 1, 2, 3].map((i) => `${y - i}–${String((y - i + 1) % 100).padStart(2, '0')}`);
}

export function OverviewView({ season, setSeason, current, goTo }: { season: string; setSeason: (s: string) => void; current: string; goTo: (t: Tab) => void }) {
  const o = useOverview(season);
  const canView = useCan('finance.view');
  const canManage = useCan('finance.manage');
  if (o.isLoading) return <Spinner />;
  if (o.error || !o.data) return <Banner tone="danger">Couldn't load finances. Check your connection and try again.</Banner>;
  const d = o.data;
  if (!d.accounts.length)
    return (
      <EmptyState
        icon={<PiggyBank />}
        title="No money accounts yet"
        body={
          <>
            {canManage
              ? 'Add your school account or cash box under Accounts and budgets. HCB is set up in the setup wizard (Edit > Tabs > Finances).'
              : 'A mentor or your treasurer sets up the team’s accounts first.'}
            <ModulePurpose moduleId="finance" compact className="mt-3 text-left" />
          </>
        }
        action={canManage && <Button onClick={() => goTo('setup')}>Set up accounts</Button>}
      />
    );
  const total = d.accounts.reduce((s, a) => s + Number(a.balance ?? 0), 0);
  const budgeted = d.categories.filter((c) => c.budget != null);
  const unbudgeted = d.categories.filter((c) => c.budget == null && c.spent > 0).sort((a, b) => b.spent - a.spent);
  const spent = d.categories.reduce((s, c) => s + Number(c.spent), 0);
  const received = d.categories.reduce((s, c) => s + Number(c.received), 0);

  return (
    <div className="space-y-5">
      {d.accounts
        .filter((a) => a.error)
        .map((a) => (
          <Banner key={a.id} tone="warning" title={`${a.name}: couldn't sync with HCB`}>
            {a.error}
          </Banner>
        ))}

      <section aria-label="Balances" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-[12.5px] font-medium text-muted">All accounts</p>
          <p className="tabular mt-1 text-[26px] leading-tight font-bold">{money(total)}</p>
          {d.owed > 0 && (
            <button type="button" onClick={() => goTo('owed')} className="mt-1 flex items-center gap-1 text-[12.5px] text-warning hover:underline">
              <HandCoins className="size-3.5" aria-hidden /> {money(d.owed)} owed back to team members
            </button>
          )}
        </Card>
        {d.accounts.map((a) => (
          <AccountCard key={a.id} a={a} />
        ))}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-[15px] font-semibold">Season {season}</h2>
          <Select value={season} onChange={(e) => setSeason(e.target.value)} className="w-32" aria-label="Season">
            {seasonsAround(current).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Card className="p-4">
            <p className="text-[12.5px] font-medium text-muted">Money in</p>
            <p className="tabular text-[20px] font-semibold text-success">{money(received)}</p>
          </Card>
          <Card className="p-4">
            <p className="text-[12.5px] font-medium text-muted">Money out</p>
            <p className="tabular text-[20px] font-semibold">{money(spent)}</p>
          </Card>
        </div>

        {budgeted.length > 0 ? (
          <Card className="space-y-4 p-4">
            <h3 className="text-[14px] font-semibold">Budgets</h3>
            {budgeted.map((c) => (
              <Meter key={c.category} label={c.category} value={Number(c.spent)} max={Number(c.budget)} format={(n) => money(n)} />
            ))}
          </Card>
        ) : (
          canManage && (
            <p className="text-[13px] text-muted">
              Budgets are optional.{' '}
              <button type="button" className="text-accent underline" onClick={() => goTo('setup')}>
                Set a budget per category
              </button>{' '}
              to see how much is left.
            </p>
          )
        )}

        {unbudgeted.length > 0 && <SpendingList title={budgeted.length ? 'Spent without a budget' : 'Spending by category'} rows={unbudgeted} />}
        {canView && (
          <p className="text-[12.5px] text-muted">
            <button type="button" className="text-accent underline" onClick={() => goTo('transactions')}>
              See every transaction
            </button>
          </p>
        )}
      </section>
    </div>
  );
}

function AccountCard({ a }: { a: Overview['accounts'][number] }) {
  const Icon = ICON[a.kind];
  return (
    <Card className="p-4">
      <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-muted">
        <Icon className="size-3.5" aria-hidden /> {a.name}
      </p>
      <p className="tabular mt-1 text-[22px] leading-tight font-semibold">{a.balance == null ? 'Not synced yet' : money(a.balance)}</p>
      <div className="mt-1 space-y-0.5 text-[12px] text-muted">
        {a.kind === 'hcb' &&
          (a.error ? (
            <p className="flex items-center gap-1 text-warning">
              <CircleAlert className="size-3.5" aria-hidden /> Sync problem
            </p>
          ) : a.catching_up ? (
            <p className="flex items-center gap-1">
              <RefreshCw className="size-3.5" aria-hidden /> Copying HCB history…
            </p>
          ) : a.synced_at ? (
            <p>
              From HCB, updated <RelativeTime date={a.synced_at} />
            </p>
          ) : (
            <p>Copies from HCB within 15 minutes</p>
          ))}
        {Number(a.waiting) < 0 && (
          <p className="flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden /> {money(-a.waiting)} of purchases waiting for HCB charges
          </p>
        )}
      </div>
    </Card>
  );
}

function SpendingList({ title, rows }: { title: string; rows: Overview['categories'] }) {
  const max = Math.max(...rows.map((r) => Number(r.spent)), 1);
  return (
    <Card className="p-4">
      <h3 className="mb-3 text-[14px] font-semibold">{title}</h3>
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.category} className="text-[13px]">
            <div className="flex justify-between gap-2">
              <span className={r.category === 'Uncategorized' ? 'text-muted italic' : ''}>{r.category}</span>
              <span className="tabular text-muted">{money(r.spent)}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-bg-subtle">
              <div className="h-full rounded-full bg-accent" style={{ width: `${(Number(r.spent) / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
