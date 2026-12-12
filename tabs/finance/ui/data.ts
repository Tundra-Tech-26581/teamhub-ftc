import { useQuery } from '@tanstack/react-query';
import { useModuleSettings, useRows, useSupabase } from '@teamhub/sdk';

export interface Account {
  id: string;
  name: string;
  kind: 'hcb' | 'bank' | 'cash';
  hcb_org: string | null;
  opening_balance: number;
  hcb_balance: number | null;
  hcb_synced_at: string | null;
  hcb_backfill_page: number | null;
  hcb_error: string | null;
  archived: boolean;
  from_wizard: boolean;
}

export interface Tx {
  id: string;
  account_id: string | null;
  amount: number;
  date: string;
  memo: string | null;
  category: string | null;
  note: string | null;
  team_id: string | null;
  source: 'manual' | 'hcb' | 'purchase';
  expected: boolean;
  is_transfer: boolean;
  hcb_id: string | null;
  hcb_type: string | null;
  pending: boolean;
  receipt_missing: boolean | null;
  purchase_id: string | null;
  paid_by: string | null;
  reimbursed_at: string | null;
  reimbursed_account_id: string | null;
  covers: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Budget {
  id: string;
  season: string;
  category: string;
  amount: number;
}

export interface Overview {
  season: string;
  accounts: { id: string; name: string; kind: Account['kind']; balance: number | null; waiting: number; synced_at: string | null; error: string | null; catching_up: boolean }[];
  categories: { category: string; budget: number | null; spent: number; received: number }[];
  owed: number;
  owed_count: number;
}

export const useCategories = () => useModuleSettings<{ categories: string[] }>('finance').categories ?? [];

export const useOverview = (season: string) => {
  const sb = useSupabase();
  return useQuery({
    queryKey: ['finance', 'overview', season],
    queryFn: async () => {
      const { data, error } = await sb.rpc('fin_overview', { p_season: season });
      if (error) throw error;
      return data as Overview;
    },
  });
};

export const useAccounts = () => useRows<Account>(['finance', 'accounts'], (sb) => sb.from('fin_accounts').select('*').order('name'));
// Newest first. Everyone sees their own claims; people with finance.view see everything (row-level security decides).
export const useTransactions = () =>
  useRows<Tx>(['finance', 'transactions'], (sb) => sb.from('fin_transactions').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }).limit(2000));
export const useBudgets = (season: string) => useRows<Budget>(['finance', 'budgets', season], (sb) => sb.from('fin_budgets').select('*').eq('season', season).order('category'));

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const money = (n: number | null | undefined) => (n == null ? '—' : usd.format(Number(n)));
/** "+$250.00" / "−$49.99" for ledger rows. */
export const signed = (n: number) => `${n < 0 ? '−' : '+'}${usd.format(Math.abs(Number(n)))}`;

export const KIND_LABEL: Record<Account['kind'], string> = { hcb: 'HCB', bank: 'Bank or school account', cash: 'Cash' };

/** What a transaction is, in words, for the list. */
export function describe(t: Tx, accounts: Account[]): string {
  if (t.expected) return 'Waiting for its HCB charge';
  if (t.paid_by && !t.reimbursed_at) return 'Paid personally, owed back';
  if (t.paid_by) return `Paid personally, reimbursed from ${accounts.find((a) => a.id === t.reimbursed_account_id)?.name ?? 'an account'}`;
  if (t.is_transfer) return 'Transfer between our accounts';
  if (t.source === 'hcb') return t.pending ? 'HCB (still processing)' : `HCB ${HCB_TYPE[t.hcb_type ?? ''] ?? (t.hcb_type ?? '').replace(/_/g, ' ')}`;
  return accounts.find((a) => a.id === t.account_id)?.name ?? '';
}

const HCB_TYPE: Record<string, string> = {
  card_charge: 'card',
  donation: 'donation',
  invoice: 'invoice',
  hcb_fee: 'fee',
  ach_transfer: 'bank transfer',
  check: 'check',
  transfer: 'transfer',
  reimbursement: 'reimbursement',
};

/** Today's date as YYYY-MM-DD in the person's own time zone. */
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Season label for a date, the same rule as the database (fin_season_of): seasons start in August. */
export function seasonOf(date: string): string {
  const [y, m] = date.split('-').map(Number);
  const start = m >= 8 ? y : y - 1;
  return `${start}–${String((start + 1) % 100).padStart(2, '0')}`;
}
