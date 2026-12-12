import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Clock, FileWarning, Link2, Link2Off, MoreHorizontal, Pencil, PiggyBank, Trash2 } from 'lucide-react';
import {
  Badge,
  Banner,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Menu,
  SearchInput,
  Segmented,
  Select,
  Spinner,
  Textarea,
  cn,
  matches,
  toast,
  useConfirm,
} from '@teamhub/ui';
import { friendlyError, PersonName, PersonPicker, useCan, useMe, useSupabase } from '@teamhub/sdk';
import { describe, money, signed, today, useAccounts, useCategories, useTransactions, type Account, type Tx } from './data';

const NEEDS = '__needs__';

export function Ledger() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const canManage = useCan('finance.manage');
  const tx = useTransactions();
  const accounts = useAccounts();
  const categories = useCategories();
  const [account, setAccount] = useState('');
  const [category, setCategory] = useState('');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Tx | null>(null);
  const [matching, setMatching] = useState<Tx | null>(null);
  if (tx.isLoading || accounts.isLoading) return <Spinner />;
  const accts = accounts.data ?? [];
  const all = tx.data ?? [];
  const usedCats = [...new Set([...categories, ...all.map((t) => t.category).filter((c): c is string => !!c)])];
  const list = all.filter(
    (t) =>
      (!account || t.account_id === account || t.reimbursed_account_id === account) &&
      (!category || (category === NEEDS ? !t.category && !t.is_transfer && !t.expected : t.category === category)) &&
      (!q || matches(`${t.memo ?? ''} ${t.note ?? ''} ${t.category ?? ''} ${Math.abs(t.amount).toFixed(2)}`, q)),
  );
  const needs = all.filter((t) => !t.category && !t.is_transfer && !t.expected).length;
  const refresh = () => qc.invalidateQueries({ queryKey: ['finance'] });
  const setCat = async (t: Tx, c: string) => {
    const { error } = await sb.from('fin_transactions').update({ category: c || null }).eq('id', t.id);
    if (error) return toast.error(friendlyError(error));
    refresh();
  };
  const unmatch = async (t: Tx) => {
    const { error } = await sb.rpc('fin_unmatch', { p_hcb: t.id });
    if (error) return toast.error(friendlyError(error));
    toast.success('Unmatched');
    refresh();
  };
  const remove = async (t: Tx) => {
    if (!(await confirm({ title: 'Delete this transaction?', body: `${signed(t.amount)} · ${t.memo ?? ''}`, confirmLabel: 'Delete', danger: true }))) return;
    const { error } = await sb.from('fin_transactions').delete().eq('id', t.id);
    if (error) return toast.error(friendlyError(error));
    refresh();
  };

  // Group by month, newest first.
  const months = new Map<string, Tx[]>();
  for (const t of list) months.set(t.date.slice(0, 7), [...(months.get(t.date.slice(0, 7)) ?? []), t]);

  return (
    <div className="space-y-4">
      {canManage && needs > 0 && category !== NEEDS && (
        <Banner tone="info" action={<Button size="sm" onClick={() => setCategory(NEEDS)}>Sort them</Button>}>
          {needs} transaction{needs === 1 ? '' : 's'} need a category so budgets add up.
        </Banner>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Search notes or amounts" className="w-56" />
        <Select value={account} onChange={(e) => setAccount(e.target.value)} className="w-48" aria-label="Account">
          <option value="">All accounts</option>
          {accts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.archived ? ' (archived)' : ''}
            </option>
          ))}
        </Select>
        <Select value={category} onChange={(e) => setCategory(e.target.value)} className="w-52" aria-label="Category">
          <option value="">All categories</option>
          <option value={NEEDS}>Needs a category ({needs})</option>
          {usedCats.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      </div>
      {!list.length ? (
        <EmptyState icon={<PiggyBank />} title={all.length ? 'Nothing matches' : 'No transactions yet'} body={all.length ? 'Try another filter.' : 'Record money in or out, or set up HCB in the setup wizard to copy its transactions in.'} />
      ) : (
        [...months.entries()].map(([m, rows]) => (
          <section key={m}>
            <h3 className="mb-1.5 text-[12.5px] font-semibold text-muted">{new Date(`${m}-01T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
            <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
              {rows.map((t) => (
                <TxRow
                  key={t.id}
                  t={t}
                  accounts={accts}
                  categories={usedCats}
                  canManage={canManage}
                  onCategory={(c) => setCat(t, c)}
                  onEdit={() => setEditing(t)}
                  onMatch={() => setMatching(t)}
                  onUnmatch={() => unmatch(t)}
                  onDelete={() => remove(t)}
                />
              ))}
            </ul>
          </section>
        ))
      )}
      {editing && <TxDialog tx={editing} onClose={() => setEditing(null)} />}
      {matching && <MatchDialog tx={matching} all={all} accounts={accts} onClose={() => setMatching(null)} />}
    </div>
  );
}

function TxRow({
  t,
  accounts,
  categories,
  canManage,
  onCategory,
  onEdit,
  onMatch,
  onUnmatch,
  onDelete,
}: {
  t: Tx;
  accounts: Account[];
  categories: string[];
  canManage: boolean;
  onCategory: (c: string) => void;
  onEdit: () => void;
  onMatch: () => void;
  onUnmatch: () => void;
  onDelete: () => void;
}) {
  const hcb = t.source === 'hcb';
  const canMatch = canManage && ((hcb && !t.pending && t.amount < 0 && !t.covers && !t.purchase_id) || t.expected);
  const canUnmatch = canManage && hcb && (!!t.covers || !!t.purchase_id);
  return (
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5', (t.expected || t.pending) && 'bg-bg-subtle/50')}>
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate text-[13.5px] font-medium">{t.memo || (t.is_transfer ? 'Transfer' : 'No description')}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
          <span>{new Date(`${t.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
          <span>{describe(t, accounts)}</span>
          {t.paid_by && (
            <span>
              by <PersonName id={t.paid_by} />
            </span>
          )}
          {t.expected && <Clock className="size-3.5" aria-label="Waiting" />}
          {hcb && t.receipt_missing && !t.pending && t.amount < 0 && (
            <span className="flex items-center gap-0.5 text-warning">
              <FileWarning className="size-3.5" aria-hidden /> receipt missing on HCB
            </span>
          )}
          {(t.purchase_id || t.covers) && (
            <span className="flex items-center gap-0.5">
              <Link2 className="size-3.5" aria-hidden /> {t.covers ? 'pays back an expense' : 'purchase request'}
            </span>
          )}
        </p>
        {t.note && <p className="mt-0.5 text-[12px] text-muted italic">{t.note}</p>}
      </div>
      <div className="flex items-center gap-2">
        {t.is_transfer ? (
          <Badge tone="neutral">Transfer</Badge>
        ) : canManage && !t.expected ? (
          <Select value={t.category ?? ''} onChange={(e) => onCategory(e.target.value)} className={cn('h-8 w-44 text-[12.5px]', !t.category && 'border-warning')} aria-label="Category">
            <option value="">Needs a category</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        ) : (
          t.category && <Badge tone="neutral">{t.category}</Badge>
        )}
        <span className={cn('tabular w-24 text-right text-[14px] font-semibold', t.amount > 0 && 'text-success', (t.expected || t.pending) && 'opacity-60')}>{signed(t.amount)}</span>
        {canManage && (
          <Menu
            trigger={
              <IconButton label="Transaction options" size="sm">
                <MoreHorizontal className="size-4" />
              </IconButton>
            }
            items={[
              { label: hcb ? 'Add a note or team' : 'Edit', icon: <Pencil className="size-4" />, onSelect: onEdit },
              ...(canMatch ? [{ label: t.expected ? 'Match to its HCB charge' : 'Match to a purchase or reimbursement', icon: <Link2 className="size-4" />, onSelect: onMatch }] : []),
              ...(canUnmatch ? [{ label: 'Unmatch', icon: <Link2Off className="size-4" />, onSelect: onUnmatch }] : []),
              ...(!hcb ? [{ label: 'Delete', icon: <Trash2 className="size-4" />, onSelect: onDelete, danger: true }] : []),
            ]}
          />
        )}
      </div>
    </li>
  );
}

/** Record money in or out (people who manage finances). HCB rows: only note, category and transfer can change. */
export function TxDialog({ tx, onClose, preset }: { tx?: Tx; onClose: () => void; preset?: Partial<Tx> }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const accounts = (useAccounts().data ?? []).filter((a) => !a.archived || a.id === tx?.account_id);
  const categories = useCategories();
  const hcb = tx?.source === 'hcb';
  const base = { ...preset, ...tx };
  const [dir, setDir] = useState<'out' | 'in'>(base.amount != null && base.amount > 0 ? 'in' : 'out');
  const [amount, setAmount] = useState(base.amount != null ? String(Math.abs(base.amount)) : '');
  const [date, setDate] = useState(base.date ?? today());
  const [memo, setMemo] = useState(base.memo ?? '');
  const [category, setCategory] = useState(base.category ?? '');
  const [note, setNote] = useState(base.note ?? '');
  const [from, setFrom] = useState(base.paid_by ? 'person' : (base.account_id ?? accounts.find((a) => a.kind !== 'hcb')?.id ?? accounts[0]?.id ?? 'person'));
  const [payer, setPayer] = useState<string[]>(base.paid_by ? [base.paid_by] : [me.id]);
  const [transfer, setTransfer] = useState(!!base.is_transfer);
  const [busy, setBusy] = useState(false);
  const acct = accounts.find((a) => a.id === from);
  const save = async () => {
    setBusy(true);
    const value = Math.round(Number(amount) * 100) / 100;
    const row: Record<string, unknown> = hcb
      ? { category: category || null, note: note.trim() || null, is_transfer: transfer }
      : {
          amount: dir === 'out' || from === 'person' ? -value : value,
          date,
          memo: memo.trim() || null,
          category: transfer ? null : category || null,
          note: note.trim() || null,
          is_transfer: from !== 'person' && transfer,
          account_id: from === 'person' ? null : from,
          paid_by: from === 'person' ? (payer[0] ?? null) : null,
          source: base.source ?? 'manual',
          purchase_id: base.purchase_id ?? null,
        };
    const { error } = tx ? await sb.from('fin_transactions').update(row).eq('id', tx.id) : await sb.from('fin_transactions').insert(row);
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(tx ? 'Saved' : acct?.kind === 'hcb' ? 'Recorded: it will match its HCB charge when HCB shows it' : 'Recorded');
    qc.invalidateQueries({ queryKey: ['finance'] });
    onClose();
  };
  const valid = hcb || (Number(amount) > 0 && !!date && (from !== 'person' || payer.length === 1));
  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title={hcb ? 'HCB transaction' : tx ? 'Edit transaction' : 'Record money'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!valid}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {hcb ? (
          <p className="rounded-md bg-bg-subtle px-3 py-2 text-[13px]">
            <b>{signed(tx!.amount)}</b> on {tx!.date} · {tx!.memo}
            <span className="block text-[12px] text-muted">Amount, date and description come from HCB and can’t be changed here.</span>
          </p>
        ) : (
          <>
            {from !== 'person' && (
              <Segmented
                value={dir}
                onChange={setDir}
                options={[
                  { value: 'out', label: 'Money out' },
                  { value: 'in', label: 'Money in' },
                ]}
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount ($)">
                {(id) => <Input id={id} type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />}
              </Field>
              <Field label="Date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
            </div>
            <Field label="What for">{(id) => <Input id={id} value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={300} placeholder="goBILDA servos and hubs" />}</Field>
            <Field label={dir === 'out' ? 'Paid from' : 'Went into'}>
              {(id) => (
                <Select id={id} value={from} onChange={(e) => setFrom(e.target.value)}>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.kind === 'hcb' ? ' (waits for the HCB charge, then matches it)' : ''}
                    </option>
                  ))}
                  {dir === 'out' && <option value="person">Someone paid with their own money (owed back)</option>}
                </Select>
              )}
            </Field>
            {from === 'person' && <PersonPicker value={payer} onChange={setPayer} label="Who paid" />}
          </>
        )}
        {(hcb || from !== 'person') && (
          <Checkbox checked={transfer} onChange={setTransfer} label="Moving money between our own accounts (not spending or income)" />
        )}
        {!transfer && (
          <Field label="Category" optional>
            {(id) => (
              <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Choose later</option>
                {[...new Set([...categories, ...(category ? [category] : [])])].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Note" optional>
          {(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} placeholder="Receipt is in the team Drive" />}
        </Field>
        <p className="text-[12px] text-muted">Visible to people who can see every transaction (set in the setup wizard).</p>
      </div>
    </Dialog>
  );
}

/** Match an HCB charge to a purchase waiting for it, or to money someone is owed; or the other way round. */
function MatchDialog({ tx, all, accounts, onClose }: { tx: Tx; all: Tx[]; accounts: Account[]; onClose: () => void }) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const fromHcb = tx.source === 'hcb';
  const near = (a: Tx, b: Tx) => Math.abs(Math.abs(a.amount) - Math.abs(b.amount)) + Math.abs(Date.parse(a.date) - Date.parse(b.date)) / 864e5 / 10;
  const options = (
    fromHcb
      ? all.filter((t) => (t.expected && t.account_id === tx.account_id) || (t.paid_by && !t.reimbursed_at))
      : all.filter((t) => t.source === 'hcb' && t.account_id === tx.account_id && !t.pending && t.amount < 0 && !t.covers && !t.purchase_id)
  )
    .sort((a, b) => near(a, tx) - near(b, tx))
    .slice(0, 12);
  const link = async (other: Tx) => {
    const { error } = await sb.rpc('fin_match', fromHcb ? { p_hcb: tx.id, p_target: other.id } : { p_hcb: other.id, p_target: tx.id });
    if (error) return toast.error(friendlyError(error));
    toast.success('Matched');
    qc.invalidateQueries({ queryKey: ['finance'] });
    onClose();
  };
  return (
    <Dialog open onOpenChange={(x) => !x && onClose()} title={fromHcb ? 'What did this HCB charge pay for?' : 'Which HCB charge paid for this?'}>
      <p className="mb-3 text-[13px] text-muted">
        {signed(tx.amount)} on {tx.date} · {tx.memo}
      </p>
      {!options.length ? (
        <p className="text-[13px] text-muted">{fromHcb ? 'No purchases are waiting for an HCB charge, and nobody is owed money.' : 'No unmatched HCB charges on this account yet. They appear within 15 minutes of showing on HCB.'}</p>
      ) : (
        <ul className="space-y-1.5">
          {options.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => link(o)} className="flex w-full items-center gap-3 rounded-md border border-border px-3 py-2 text-left hover:bg-bg-subtle">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{o.memo || 'No description'}</span>
                  <span className="block text-[12px] text-muted">
                    {o.date} · {describe(o, accounts)}
                    {o.paid_by && (
                      <>
                        {' '}
                        by <PersonName id={o.paid_by} />
                      </>
                    )}
                  </span>
                </span>
                {Math.abs(o.amount) === Math.abs(tx.amount) && <Badge tone="success">Same amount</Badge>}
                <span className="tabular font-semibold">{money(Math.abs(o.amount))}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 flex items-center gap-1 text-[12px] text-muted">
        <ArrowLeftRight className="size-3.5" aria-hidden /> Matching keeps the money from counting twice. You can undo it from the HCB transaction.
      </p>
    </Dialog>
  );
}
