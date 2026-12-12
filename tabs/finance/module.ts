import { z } from 'zod';
import { defineModule, definePermissions } from '@teamhub/sdk/define';

// Who sees what is chosen in the setup wizard (Edit > Permissions); these are the defaults.
export const permissions = definePermissions('finance', {
  view_summary: { label: 'See balances and how much budget is left', default: ['member', 'captain', 'mentor'], simple: true },
  view: { label: 'See every transaction, who paid and who is owed', default: ['mentor'], positions: ['pos_treasurer'], simple: true },
  manage: {
    label: 'Record money in and out, set budgets, link HCB and mark reimbursements paid',
    default: ['mentor'],
    positions: ['pos_treasurer'],
    simple: true,
  },
});

const DEFAULT_CATEGORIES = [
  'Parts and materials',
  'Tools and equipment',
  'Registration and event fees',
  'Travel and lodging',
  'Food',
  'Outreach',
  'Merch',
  'Donations',
  'Sponsorships',
  'Grants',
  'Fundraising',
  'Bank and HCB fees',
  'Other',
];

export const settings = z.object({
  hcbOrganization: z
    .string()
    .regex(/^([A-Za-z0-9_-]{2,80})?$/, 'Letters, numbers, - and _ only (for example org_7Xu7K8 or 26581-tundra-tech)')
    .default('')
    .meta({
      title: 'HCB organization (optional)',
      description:
        'If your team banks with HCB (hcb.hackclub.com), enter your organization’s slug from its address (hcb.hackclub.com/26581-tundra-tech → 26581-tundra-tech) or its id (org_…). TeamHub then copies your HCB balance and transactions in every 15 minutes, read-only. Your HCB organization must have Transparency mode turned on (HCB > Settings). Leave empty if you don’t use HCB; clearing it later keeps the history already copied.',
    }),
  hcbAccountName: z.string().min(1).max(80).default('HCB').meta({ title: 'Name for the HCB account in TeamHub' }),
  categories: z
    .array(z.string().min(1).max(60))
    .default(DEFAULT_CATEGORIES)
    .meta({
      title: 'Categories',
      description: 'Used for budgets and for sorting money in and out. Renaming one later leaves old entries under the old name.',
    }),
});

export default defineModule({
  id: 'finance',
  prefix: 'fin_',
  name: 'Finances',
  category: 'outreach',
  icon: 'Wallet',
  summary: 'Balances, money in and out, budgets and reimbursements, with your HCB account synced automatically.',
  purpose: 'Track where the team’s money is, what it was spent on, and who is owed money back.',
  notFor: [
    { text: 'Asking a mentor to buy something', goTo: 'purchases' },
    { text: 'Sponsor relationships and follow-ups', goTo: 'sponsors' },
    { text: 'Collecting money from people (use HCB donations or your school)', goTo: 'link:website' },
  ],
  footprint: 'Tiny (one row per transaction)',
  stores:
    'Your money accounts (HCB, school account, cash), each transaction (amount, date, category, note), season budgets, and who paid personally and was reimbursed. HCB transactions are copied from HCB’s public transparency data. Never card or bank numbers.',
  settings,
  permissions,
  suggestedPositions: ['Treasurer'],
  entities: ['transaction'],
  refVisibility: {
    transaction: "exists (select 1 from fin_transactions t where t.id::text = {id} and (teamhub_can('finance.view', null) or t.paid_by = auth.uid()))",
  },
  buckets: [],
  toolLinkSlots: ['website'],
  viewPerm: 'finance.view_summary',
  widgets: [{ id: 'reimbursements', title: 'Reimbursements owed', defaultFor: ['mentor'] }],
  exportTables: ['fin_accounts', 'fin_transactions', 'fin_budgets'],
});
