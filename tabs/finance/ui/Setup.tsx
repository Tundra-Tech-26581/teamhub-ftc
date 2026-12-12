import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Copy, ExternalLink, Pencil, Plus } from 'lucide-react';
import { Badge, Banner, Button, Card, Dialog, Field, IconButton, Input, RelativeTime, Select, Spinner, toast } from '@teamhub/ui';
import { friendlyError, useSupabase } from '@teamhub/sdk';
import { KIND_LABEL, money, useAccounts, useBudgets, useCategories, type Account } from './data';

export function Setup({ season, setSeason, current }: { season: string; setSeason: (s: string) => void; current: string }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Accounts />
      <Budgets season={season} setSeason={setSeason} current={current} />
    </div>
  );
}

function Accounts() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const accounts = useAccounts();
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  if (accounts.isLoading) return <Spinner />;
  const list = accounts.data ?? [];
  const hasHcb = list.some((a) => a.kind === 'hcb' && !a.archived);
  const archive = async (a: Account, archived: boolean) => {
    const { error } = await sb.from('fin_accounts').update({ archived }).eq('id', a.id);
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['finance'] });
  };
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-[15px] font-semibold">Accounts</h2>
        <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
          Add account
        </Button>
      </div>
      {!hasHcb && (
        <Banner tone="info" title="Banking with HCB?">
          Ask whoever runs the setup wizard to enter your HCB organization under <b>Edit &gt; Tabs &gt; Finances</b>. Your HCB balance and
          transactions then copy in by themselves every 15 minutes.
        </Banner>
      )}
      <ul className="space-y-2">
        {list.map((a) => (
          <li key={a.id}>
            <Card className={`p-3.5 ${a.archived ? 'opacity-60' : ''}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold">
                    {a.name} <Badge tone="neutral">{KIND_LABEL[a.kind]}</Badge>
                    {a.archived && <Badge tone="neutral">Archived</Badge>}
                  </p>
                  {a.kind === 'hcb' ? (
                    <div className="mt-1 space-y-0.5 text-[12.5px] text-muted">
                      <p>
                        <a className="inline-flex items-center gap-1 text-accent hover:underline" href={`https://hcb.hackclub.com/${a.hcb_org}`} target="_blank" rel="noreferrer">
                          hcb.hackclub.com/{a.hcb_org} <ExternalLink className="size-3" aria-hidden />
                        </a>
                      </p>
                      <p>
                        {a.hcb_error
                          ? a.hcb_error
                          : a.hcb_backfill_page != null
                            ? 'Copying HCB history…'
                            : a.hcb_synced_at
                              ? <>Synced <RelativeTime date={a.hcb_synced_at} />, balance {money(a.hcb_balance)}</>
                              : 'Waiting for the first sync (within 15 minutes)'}
                      </p>
                      {a.from_wizard && <p>Set up in the setup wizard (Edit &gt; Tabs &gt; Finances). Change or remove it there.</p>}
                    </div>
                  ) : (
                    <p className="mt-1 text-[12.5px] text-muted">Starting balance {money(a.opening_balance)}</p>
                  )}
                </div>
                {!a.from_wizard && (
                  <>
                    {a.kind !== 'hcb' && (
                      <IconButton label={`Edit ${a.name}`} size="sm" onClick={() => setEditing(a)}>
                        <Pencil className="size-4" />
                      </IconButton>
                    )}
                    <IconButton label={a.archived ? `Bring back ${a.name}` : `Archive ${a.name}`} size="sm" onClick={() => archive(a, !a.archived)}>
                      {a.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                    </IconButton>
                  </>
                )}
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-muted">Archived accounts keep their history but disappear from balances. Never store account or card numbers here.</p>
      {editing && <AccountDialog account={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function AccountDialog({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const [name, setName] = useState(account?.name ?? '');
  const [kind, setKind] = useState<'bank' | 'cash'>(account?.kind === 'cash' ? 'cash' : 'bank');
  const [opening, setOpening] = useState(String(account?.opening_balance ?? '0'));
  const save = async () => {
    const row = { name: name.trim(), kind, opening_balance: Number(opening) || 0 };
    const { error } = account ? await sb.from('fin_accounts').update(row).eq('id', account.id) : await sb.from('fin_accounts').insert(row);
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['finance'] });
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title={account ? 'Edit account' : 'Add an account'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={!name.trim()}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Name">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="School activity account" autoFocus />}</Field>
        <Field label="Kind">
          {(id) => (
            <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as 'bank' | 'cash')}>
              <option value="bank">Bank or school account</option>
              <option value="cash">Cash (cash box, fundraiser money)</option>
            </Select>
          )}
        </Field>
        <Field label="Balance when you started tracking here ($)">
          {(id) => <Input id={id} type="number" inputMode="decimal" step="0.01" value={opening} onChange={(e) => setOpening(e.target.value)} />}
        </Field>
        <p className="text-[12px] text-muted">The balance shown is this starting balance plus everything recorded since. HCB is set up in the setup wizard instead.</p>
      </div>
    </Dialog>
  );
}

function Budgets({ season, setSeason, current }: { season: string; setSeason: (s: string) => void; current: string }) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const categories = useCategories();
  const budgets = useBudgets(season);
  const y = Number(current.slice(0, 4));
  const seasons = [y + 1, y, y - 1, y - 2].map((s) => `${s}–${String((s + 1) % 100).padStart(2, '0')}`);
  const prev = `${Number(season.slice(0, 4)) - 1}–${String(Number(season.slice(0, 4)) % 100).padStart(2, '0')}`;
  const rows = [...new Set([...categories, ...(budgets.data ?? []).map((b) => b.category)])];
  const total = (budgets.data ?? []).reduce((s, b) => s + Number(b.amount), 0);
  const set = async (category: string, value: string) => {
    const existing = budgets.data?.find((b) => b.category === category);
    const amount = value.trim() === '' ? null : Number(value);
    const { error } =
      amount == null
        ? existing
          ? await sb.from('fin_budgets').delete().eq('id', existing.id)
          : { error: null }
        : await sb.from('fin_budgets').upsert({ season, category, amount }, { onConflict: 'season,category' });
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['finance'] });
  };
  const copyPrev = async () => {
    const { data, error } = await sb.from('fin_budgets').select('category, amount').eq('season', prev);
    if (error || !data?.length) return toast.error(error ? friendlyError(error) : `No budgets in ${prev}`);
    const res = await sb.from('fin_budgets').upsert(data.map((b) => ({ ...b, season })), { onConflict: 'season,category' });
    if (res.error) return toast.error(friendlyError(res.error));
    toast.success(`Copied ${data.length} budgets from ${prev}`);
    qc.invalidateQueries({ queryKey: ['finance'] });
  };
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-[15px] font-semibold">Budgets</h2>
        <Select value={season} onChange={(e) => setSeason(e.target.value)} className="w-32" aria-label="Season">
          {seasons.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </Select>
        <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={copyPrev}>
          Copy {prev}
        </Button>
      </div>
      <p className="text-[12.5px] text-muted">Optional. Leave a category empty for no budget. Everyone who can see finances sees how much of each budget is left.</p>
      {budgets.isLoading ? (
        <Spinner />
      ) : (
        <Card className="divide-y divide-border">
          {rows.map((c) => {
            const b = budgets.data?.find((x) => x.category === c);
            return (
              <label key={`${season}:${c}:${b?.amount ?? ''}`} className="flex items-center gap-3 px-3.5 py-2">
                <span className="flex-1 text-[13.5px]">{c}</span>
                <span className="text-[13px] text-muted">$</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="1"
                  defaultValue={b ? String(Number(b.amount)) : ''}
                  placeholder="No budget"
                  className="h-9 w-32 text-right"
                  aria-label={`Budget for ${c}`}
                  onBlur={(e) => e.target.value !== (b ? String(Number(b.amount)) : '') && set(c, e.target.value)}
                />
              </label>
            );
          })}
          <div className="flex items-center justify-between px-3.5 py-2.5 text-[13.5px] font-semibold">
            <span>Total budget</span>
            <span className="tabular">{money(total)}</span>
          </div>
        </Card>
      )}
      <p className="text-[12px] text-muted">Categories are set in the setup wizard (Edit &gt; Tabs &gt; Finances).</p>
    </section>
  );
}
