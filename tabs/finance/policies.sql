-- Re-applied on every plan. Every object must start with fin_.
-- Finances are program-wide. Who holds each permission is set in the setup wizard (Edit > Permissions).
--   finance.view_summary  balances and budget totals (through fin_overview), plus your own reimbursement claims
--   finance.view          every transaction
--   finance.manage        record, sort, match, budgets, accounts, mark reimbursements paid
alter table fin_accounts enable row level security;
alter table fin_transactions enable row level security;
alter table fin_budgets enable row level security;
alter table fin_hcb_requests enable row level security;

create policy fin_accounts_read on fin_accounts for select to authenticated using (teamhub_can('finance.view_summary', null));
create policy fin_accounts_insert on fin_accounts for insert to authenticated with check (teamhub_can('finance.manage', null));
create policy fin_accounts_update on fin_accounts for update to authenticated
  using (teamhub_can('finance.manage', null)) with check (teamhub_can('finance.manage', null));
create policy fin_accounts_delete on fin_accounts for delete to authenticated using (teamhub_can('finance.manage', null));

create policy fin_transactions_read on fin_transactions for select to authenticated
  using (teamhub_can('finance.view', null) or paid_by = (select auth.uid()));
-- Anyone who can see finances may ask to be paid back for something they bought; everything else is for managers.
create policy fin_transactions_insert on fin_transactions for insert to authenticated with check (
  teamhub_can('finance.manage', null)
  or (teamhub_can('finance.view_summary', null) and paid_by = (select auth.uid()) and account_id is null and source = 'manual')
);
create policy fin_transactions_update on fin_transactions for update to authenticated
  using (teamhub_can('finance.manage', null) or (paid_by = (select auth.uid()) and created_by = (select auth.uid()) and reimbursed_at is null))
  with check (teamhub_can('finance.manage', null) or (paid_by = (select auth.uid()) and account_id is null and reimbursed_at is null));
-- HCB rows can't be deleted (they would come back on the next sync anyway).
create policy fin_transactions_delete on fin_transactions for delete to authenticated using (
  source <> 'hcb' and (
    teamhub_can('finance.manage', null)
    or (paid_by = (select auth.uid()) and created_by = (select auth.uid()) and reimbursed_at is null)
  )
);

create policy fin_budgets_read on fin_budgets for select to authenticated using (teamhub_can('finance.view_summary', null));
create policy fin_budgets_insert on fin_budgets for insert to authenticated with check (teamhub_can('finance.manage', null));
create policy fin_budgets_update on fin_budgets for update to authenticated
  using (teamhub_can('finance.manage', null)) with check (teamhub_can('finance.manage', null));
create policy fin_budgets_delete on fin_budgets for delete to authenticated using (teamhub_can('finance.manage', null));

-- Requests to HCB are written only by the sync functions; managers may look at them when something seems stuck.
create policy fin_hcb_requests_read on fin_hcb_requests for select to authenticated using (teamhub_can('finance.manage', null));

-- Internal steps of the HCB sync and matching: only the database itself (and the permission-checked wrappers) run them.
revoke execute on function fin_hcb_ingest(uuid, jsonb, int) from public, anon, authenticated;
revoke execute on function fin_link(uuid, uuid) from public, anon, authenticated;
revoke execute on function fin_auto_match(uuid) from public, anon, authenticated;
revoke execute on function fin_hcb_request(uuid, text, int) from public, anon, authenticated;
revoke execute on function fin_hcb_sync() from public, anon, authenticated;
revoke execute on function fin_hcb_collect() from public, anon, authenticated;
revoke execute on function fin_sync_now() from public, anon;
revoke execute on function fin_collect_now() from public, anon;
revoke execute on function fin_match(uuid, uuid) from public, anon;
revoke execute on function fin_unmatch(uuid) from public, anon;
revoke execute on function fin_overview(text) from public, anon;
revoke execute on function fin_apply_hcb_setting(text, text) from public, anon, authenticated;

-- The HCB organization chosen in the setup wizard (Edit > Tabs > Finances).
select fin_apply_hcb_setting({{settings.hcbOrganization}}, {{settings.hcbAccountName}});
