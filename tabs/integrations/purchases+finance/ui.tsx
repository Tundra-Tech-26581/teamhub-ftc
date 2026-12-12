import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Clock, Link2, Receipt } from 'lucide-react';
import { Badge, Button, Dialog, Field, Input, Select, toast } from '@teamhub/ui';
import { canWith, friendlyError, PersonName, PersonPicker, useMe, useModuleSettings, useRows, useSupabase } from '@teamhub/sdk';

interface Req {
  id: string;
  item: string;
  qty: number;
  est_price: number | null;
  status: string;
  team_id: string | null;
  requested_by: string | null;
}
interface Account {
  id: string;
  name: string;
  kind: 'hcb' | 'bank' | 'cash';
  archived: boolean;
}
interface Linked {
  id: string;
  purchase_id: string;
  amount: number;
  account_id: string | null;
  expected: boolean;
  source: string;
  paid_by: string | null;
  reimbursed_at: string | null;
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const PARTS = 'Parts and materials';

/** One query for every request on the page: which purchases already have their cost recorded. */
const useLinked = () =>
  useRows<Linked>(['finance', 'purchase-links'], (sb) =>
    sb.from('fin_transactions').select('id, purchase_id, amount, account_id, expected, source, paid_by, reimbursed_at').not('purchase_id', 'is', null),
  );
const useAccounts = () => useRows<Account>(['finance', 'accounts'], (sb) => sb.from('fin_accounts').select('id, name, kind, archived').order('name'));

/** On an ordered or received purchase: record its cost (people who manage finances), or show where it was paid from. */
export default function PurchaseCost({ request: r }: { request: Req }) {
  const me = useMe();
  const linked = useLinked();
  const accounts = useAccounts();
  const [open, setOpen] = useState(false);
  if (!['ordered', 'received'].includes(r.status) || !canWith(me, 'finance.view')) return null;
  const rows = (linked.data ?? []).filter((l) => l.purchase_id === r.id);
  if (rows.length) {
    const l = rows[0];
    const acct = (accounts.data ?? []).find((a) => a.id === l.account_id);
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
        <Receipt className="size-3.5" aria-hidden />
        <span className="tabular font-medium text-fg">{usd.format(-rows.reduce((s, x) => s + Number(x.amount), 0))}</span>
        {l.paid_by ? (
          <>
            paid by <PersonName id={l.paid_by} />
            {l.reimbursed_at ? ', paid back' : <Badge tone="warning">owed back</Badge>}
          </>
        ) : l.expected ? (
          <>
            from {acct?.name ?? 'HCB'}
            <Badge tone="neutral">
              <Clock className="mr-1 inline size-3" aria-hidden />
              waiting for the HCB charge
            </Badge>
          </>
        ) : l.source === 'hcb' ? (
          <>
            from {acct?.name ?? 'HCB'}
            <Badge tone="success">
              <Link2 className="mr-1 inline size-3" aria-hidden />
              matched to HCB
            </Badge>
          </>
        ) : (
          <>from {acct?.name ?? 'an account'}</>
        )}
      </span>
    );
  }
  if (!canWith(me, 'finance.manage')) return null;
  return (
    <>
      <Button size="sm" variant="primary" icon={<Receipt className="size-4" />} onClick={() => setOpen(true)}>
        Record cost
      </Button>
      {open && <CostDialog r={r} accounts={(accounts.data ?? []).filter((a) => !a.archived)} onClose={() => setOpen(false)} />}
    </>
  );
}

function CostDialog({ r, accounts, onClose }: { r: Req; accounts: Account[]; onClose: () => void }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const categories = useModuleSettings<{ categories: string[] }>('finance').categories ?? [];
  const today = new Date();
  const [amount, setAmount] = useState(r.est_price != null ? (Number(r.est_price) * r.qty).toFixed(2) : '');
  const [date, setDate] = useState(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`);
  const [from, setFrom] = useState(accounts.find((a) => a.kind === 'hcb')?.id ?? accounts[0]?.id ?? 'person');
  const [payer, setPayer] = useState<string[]>([me.id]);
  const [category, setCategory] = useState(categories.includes(PARTS) ? PARTS : '');
  const [busy, setBusy] = useState(false);
  const hcb = accounts.find((a) => a.id === from)?.kind === 'hcb';
  const save = async () => {
    setBusy(true);
    const { error } = await sb.from('fin_transactions').insert({
      amount: -Math.round(Number(amount) * 100) / 100,
      date,
      memo: `${r.qty > 1 ? `${r.qty}× ` : ''}${r.item}`.slice(0, 300),
      category: category || null,
      team_id: r.team_id,
      source: 'purchase',
      purchase_id: r.id,
      account_id: from === 'person' ? null : from,
      paid_by: from === 'person' ? (payer[0] ?? null) : null,
    });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(hcb ? 'Recorded. It matches its HCB charge by itself when the charge shows up.' : 'Cost recorded in Finances');
    qc.invalidateQueries({ queryKey: ['finance'] });
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title="What did it cost?"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!(Number(amount) > 0) || (from === 'person' && payer.length !== 1)}>
            Record
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-[13px] text-muted">
          {r.qty > 1 ? `${r.qty}× ` : ''}
          {r.item}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Total paid, with shipping and tax ($)">
            {(id) => <Input id={id} type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />}
          </Field>
          <Field label="Date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
        </div>
        <Field label="Paid from">
          {(id) => (
            <Select id={id} value={from} onChange={(e) => setFrom(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
              <option value="person">Someone paid with their own money (owed back)</option>
            </Select>
          )}
        </Field>
        {from === 'person' && <PersonPicker value={payer} onChange={setPayer} label="Who paid" />}
        {hcb && (
          <p className="rounded-md bg-bg-subtle px-3 py-2 text-[12.5px] text-muted">
            The HCB charge shows up in Finances within 15 minutes of reaching HCB. When exactly one charge has this amount, they match
            by themselves; otherwise match it in Finances. Use the exact total from the receipt.
          </p>
        )}
        <Field label="Category" optional>
          {(id) => (
            <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Choose later</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </Dialog>
  );
}
