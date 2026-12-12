import { lazy } from 'react';
import { HandCoins, Wallet } from 'lucide-react';
import { defineClient } from '@teamhub/sdk';

// The marker string lets the bundle check prove disabled tabs contribute 0 bytes.
export default defineClient('teamhub-module:finance', {
  icon: Wallet,
  Routes: lazy(() => import('./ui/Routes')),
  widgets: [{ id: 'reimbursements', title: 'Reimbursements owed', priority: 'today', perm: 'finance.manage', component: lazy(() => import('./widgets/Reimbursements')) }],
  quickActions: [
    {
      id: 'claim',
      label: 'Ask to be paid back',
      hint: 'You bought something for the team with your own money',
      icon: HandCoins,
      perm: 'finance.view_summary',
      href: '/finance?claim=1',
      keywords: 'reimburse reimbursement receipt money paid back',
    },
  ],
  notifications: {
    'finance.claim': { text: 'asked to be paid back for something they bought' },
  },
  entities: {
    transaction: {
      label: 'Transaction',
      icon: Wallet,
      fetch: async (sb, id) => {
        const { data } = await sb.from('fin_transactions').select('id, memo, amount').eq('id', id).maybeSingle();
        return data ? { title: `${data.memo ?? 'Transaction'} ($${Math.abs(Number(data.amount)).toFixed(2)})`, href: '/finance' } : null;
      },
    },
  },
});
