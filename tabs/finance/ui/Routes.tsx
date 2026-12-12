import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { HandCoins, Plus, RefreshCw } from 'lucide-react';
import { Button, Segmented, toast } from '@teamhub/ui';
import { friendlyError, ModuleHeader, useCan, useLocalStorage, useSeason, useSupabase } from '@teamhub/sdk';
import { useAccounts } from './data';
import { Ledger, TxDialog } from './Ledger';
import { Owed, ClaimDialog } from './Owed';
import { OverviewView } from './Overview';
import { Setup } from './Setup';

type Tab = 'overview' | 'transactions' | 'owed' | 'setup';

export default function FinanceRoutes() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const season = useSeason();
  const canView = useCan('finance.view');
  const canManage = useCan('finance.manage');
  const accounts = useAccounts();
  const [tabRaw, setTab] = useLocalStorage<Tab>('teamhub-finance-tab', 'overview');
  const tab = (tabRaw === 'transactions' && !canView) || (tabRaw === 'setup' && !canManage) ? 'overview' : tabRaw;
  const [seasonPick, setSeasonPick] = useState(season);
  const [recording, setRecording] = useState(false);
  const [params, setParams] = useSearchParams();
  // "Ask to be paid back" from the quick-add menu opens /finance?claim=1.
  const [claiming, setClaimingRaw] = useState(params.get('claim') === '1');
  const setClaiming = (v: boolean) => {
    setClaimingRaw(v);
    if (!v && params.has('claim')) setParams((p) => (p.delete('claim'), p), { replace: true });
  };
  const [syncing, setSyncing] = useState(false);
  const hasHcb = (accounts.data ?? []).some((a) => a.kind === 'hcb' && !a.archived);

  const refresh = () => qc.invalidateQueries({ queryKey: ['finance'] });
  // Pick up any HCB answers that arrived since the last scheduled run (cheap; nothing happens without HCB).
  useEffect(() => {
    if (!hasHcb) return;
    void sb.rpc('fin_collect_now').then(({ data }) => data && refresh());
  }, [hasHcb]);

  /** Ask HCB now, then read the answers as they arrive (HCB usually answers within a few seconds). */
  const syncNow = async () => {
    setSyncing(true);
    const { error } = await sb.rpc('fin_sync_now');
    if (error) {
      setSyncing(false);
      return toast.error(friendlyError(error));
    }
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 2500));
      await sb.rpc('fin_collect_now');
      await refresh();
      const { data } = await sb.from('fin_hcb_requests').select('request_id').limit(1);
      if (!data?.length) break;
    }
    setSyncing(false);
    toast.success('HCB is up to date');
  };

  return (
    <div>
      <ModuleHeader
        moduleId="finance"
        actions={
          <>
            {canManage && hasHcb && (
              <Button icon={<RefreshCw className={syncing ? 'size-4 motion-safe:animate-spin' : 'size-4'} />} onClick={syncNow} disabled={syncing}>
                {syncing ? 'Syncing HCB…' : 'Sync HCB'}
              </Button>
            )}
            {canManage ? (
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setRecording(true)}>
                Record money
              </Button>
            ) : (
              <Button variant="primary" icon={<HandCoins className="size-4" />} onClick={() => setClaiming(true)}>
                Ask to be paid back
              </Button>
            )}
          </>
        }
      >
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'overview', label: 'Overview' },
            ...(canView ? [{ value: 'transactions' as Tab, label: 'Transactions' }] : []),
            { value: 'owed', label: canView ? 'Owed back' : 'My reimbursements' },
            ...(canManage ? [{ value: 'setup' as Tab, label: 'Setup' }] : []),
          ]}
        />
      </ModuleHeader>
      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
        {tab === 'overview' && <OverviewView season={seasonPick} setSeason={setSeasonPick} current={season} goTo={setTab} />}
        {tab === 'transactions' && <Ledger />}
        {tab === 'owed' && <Owed onClaim={() => setClaiming(true)} />}
        {tab === 'setup' && <Setup season={seasonPick} setSeason={setSeasonPick} current={season} />}
      </div>
      {recording && <TxDialog onClose={() => setRecording(false)} />}
      {claiming && <ClaimDialog onClose={() => setClaiming(false)} />}
    </div>
  );
}
