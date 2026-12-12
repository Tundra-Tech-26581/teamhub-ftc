import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, HandCoins, Trash2 } from 'lucide-react';
import { Badge, Button, Card, Dialog, EmptyState, Field, IconButton, Input, Select, Spinner, Textarea, toast, useConfirm } from '@teamhub/ui';
import { friendlyError, Person, PersonName, useCan, useMe, useSupabase } from '@teamhub/sdk';
import { money, today, useAccounts, useCategories, useTransactions, type Tx } from './data';

/** Money people paid out of their own pocket: what's owed back, and what was paid back. */
export function Owed({ onClaim }: { onClaim: () => void }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const canView = useCan('finance.view');
  const canManage = useCan('finance.manage');
  const tx = useTransactions();
  const accounts = useAccounts();
  const [paying, setPaying] = useState<Tx | null>(null);
  if (tx.isLoading) return <Spinner />;
  const personal = (tx.data ?? []).filter((t) => t.paid_by && (canView || t.paid_by === me.id));
  const owed = personal.filter((t) => !t.reimbursed_at);
  const paid = personal.filter((t) => t.reimbursed_at).slice(0, 30);
  const byPerson = new Map<string, Tx[]>();
  for (const t of owed) byPerson.set(t.paid_by!, [...(byPerson.get(t.paid_by!) ?? []), t]);
  const withdraw = async (t: Tx) => {
    if (!(await confirm({ title: 'Take back this request?', body: `${money(-t.amount)} · ${t.memo ?? ''}`, confirmLabel: 'Take back', danger: true }))) return;
    const { error } = await sb.from('fin_transactions').delete().eq('id', t.id);
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['finance'] });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-[13px] text-muted">
          {canView ? 'Bought something for the team with your own money? Ask to be paid back, with the receipt.' : 'Your requests to be paid back, and when they were paid. Only you and the people who can see all team finances see them.'}
        </p>
        <Button icon={<HandCoins className="size-4" />} onClick={onClaim}>
          Ask to be paid back
        </Button>
      </div>

      {!owed.length ? (
        <EmptyState icon={<CheckCircle2 />} title="Nobody is owed money" body="When someone pays for team things with their own money, it shows here until it’s paid back." />
      ) : (
        [...byPerson.entries()].map(([who, rows]) => (
          <Card key={who} className="p-4">
            <div className="mb-2 flex items-center gap-2">
              <Person id={who} />
              <span className="tabular ml-auto text-[15px] font-semibold">{money(-rows.reduce((s, t) => s + Number(t.amount), 0))} owed</span>
            </div>
            <ul className="divide-y divide-border">
              {rows.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block text-[13.5px]">{t.memo || 'No description'}</span>
                    <span className="block text-[12px] text-muted">
                      {t.date}
                      {t.category ? ` · ${t.category}` : ''}
                      {t.note ? ` · ${t.note}` : ''}
                    </span>
                  </span>
                  <span className="tabular font-semibold">{money(-t.amount)}</span>
                  {canManage && (
                    <Button size="sm" variant="primary" onClick={() => setPaying(t)}>
                      Mark paid back
                    </Button>
                  )}
                  {t.paid_by === me.id && t.created_by === me.id && (
                    <IconButton label="Take back this request" size="sm" onClick={() => withdraw(t)}>
                      <Trash2 className="size-4" />
                    </IconButton>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))
      )}

      {paid.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-[13px] font-semibold text-muted">Paid back</h3>
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {paid.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[13px]">
                <span className="min-w-0 flex-1">
                  {t.memo || 'No description'}{' '}
                  <span className="text-muted">
                    · <PersonName id={t.paid_by} /> · paid back {t.reimbursed_at} from {(accounts.data ?? []).find((a) => a.id === t.reimbursed_account_id)?.name ?? 'an account'}
                  </span>
                </span>
                <Badge tone="success">{money(-t.amount)}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}
      {paying && <PayBackDialog t={paying} all={tx.data ?? []} onClose={() => setPaying(null)} />}
    </div>
  );
}

/** Paid back from the school account or cash (recorded here), or by an HCB reimbursement (matched to it). */
function PayBackDialog({ t, all, onClose }: { t: Tx; all: Tx[]; onClose: () => void }) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const accounts = (useAccounts().data ?? []).filter((a) => !a.archived);
  const hcbCharges = all
    .filter((h) => h.source === 'hcb' && !h.pending && h.amount < 0 && !h.covers && !h.purchase_id)
    .sort((a, b) => Math.abs(Math.abs(a.amount) - Math.abs(t.amount)) - Math.abs(Math.abs(b.amount) - Math.abs(t.amount)))
    .slice(0, 8);
  const [from, setFrom] = useState(accounts.find((a) => a.kind !== 'hcb')?.id ?? '');
  const done = () => (qc.invalidateQueries({ queryKey: ['finance'] }), onClose());
  const payFrom = async () => {
    const { error } = await sb.from('fin_transactions').update({ reimbursed_account_id: from, reimbursed_at: today() }).eq('id', t.id);
    if (error) return toast.error(friendlyError(error));
    toast.success('Marked paid back');
    done();
  };
  const match = async (h: Tx) => {
    const { error } = await sb.rpc('fin_match', { p_hcb: h.id, p_target: t.id });
    if (error) return toast.error(friendlyError(error));
    toast.success('Matched to the HCB reimbursement');
    done();
  };
  return (
    <Dialog open onOpenChange={(x) => !x && onClose()} title={`Pay back ${money(-t.amount)}`}>
      <div className="space-y-4">
        <p className="text-[13px] text-muted">
          {t.memo} · <PersonName id={t.paid_by} />
        </p>
        {accounts.some((a) => a.kind !== 'hcb') && (
          <div className="space-y-2">
            <p className="text-[13px] font-semibold">Paid from the school account or cash</p>
            <div className="flex gap-2">
              <Select value={from} onChange={(e) => setFrom(e.target.value)} className="flex-1" aria-label="Paid back from">
                {accounts
                  .filter((a) => a.kind !== 'hcb')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </Select>
              <Button variant="primary" onClick={payFrom} disabled={!from}>
                Paid today
              </Button>
            </div>
          </div>
        )}
        {accounts.some((a) => a.kind === 'hcb') && (
          <div className="space-y-2">
            <p className="text-[13px] font-semibold">Paid through an HCB reimbursement</p>
            {!hcbCharges.length ? (
              <p className="text-[12.5px] text-muted">The HCB reimbursement shows up here within 15 minutes of HCB paying it.</p>
            ) : (
              <ul className="space-y-1.5">
                {hcbCharges.map((h) => (
                  <li key={h.id}>
                    <button type="button" onClick={() => match(h)} className="flex w-full items-center gap-2 rounded-md border border-border px-3 py-2 text-left text-[13px] hover:bg-bg-subtle">
                      <span className="min-w-0 flex-1 truncate">
                        {h.date} · {h.memo}
                      </span>
                      {Math.abs(h.amount) === Math.abs(t.amount) && <Badge tone="success">Same amount</Badge>}
                      <span className="tabular font-semibold">{money(-h.amount)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Ask to be paid back for something bought with your own money. */
export function ClaimDialog({ onClose }: { onClose: () => void }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const categories = useCategories();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [memo, setMemo] = useState('');
  const [category, setCategory] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { error } = await sb.from('fin_transactions').insert({
      amount: -Math.round(Number(amount) * 100) / 100,
      date,
      memo: memo.trim(),
      category: category || null,
      note: note.trim() || null,
      paid_by: me.id,
    });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success('Sent. The people who manage finances were notified.');
    qc.invalidateQueries({ queryKey: ['finance'] });
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title="Ask to be paid back"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!(Number(amount) > 0) || !memo.trim()}>
            Send
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount you paid ($)">
            {(id) => <Input id={id} type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />}
          </Field>
          <Field label="Date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        </div>
        <Field label="What you bought">{(id) => <Input id={id} value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={300} placeholder="Zip ties and Loctite from the hardware store" />}</Field>
        <Field label="Category" optional>
          {(id) => (
            <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Not sure</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Receipt" optional>
          {(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} placeholder="Where the receipt is: a Drive link, or handed to a mentor" />}
        </Field>
        <p className="text-[12px] text-muted">Only you and the people who can see all team finances see this. Never type card or bank numbers here.</p>
      </div>
    </Dialog>
  );
}
