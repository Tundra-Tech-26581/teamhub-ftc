-- Finances: where the money is, what it was spent on, and who is owed. Expand-only (npm run lint checks).
--
-- How rows count, so nothing is counted twice:
--   * A row normally moves money in (+) or out (−) of its account.
--   * HCB rows are copied from HCB's public transparency API by the database itself (fin_hcb_*), never typed in.
--     An HCB account's balance is HCB's own balance.
--   * Something recorded as paid with HCB before its charge shows up is "expected": it waits, counts nowhere, and is
--     merged into the real HCB charge when one matches (fin_match), automatically when exactly one fits.
--   * Someone paying out of pocket = a row with paid_by and no account: it counts toward budgets right away and is
--     owed back until reimbursed (from an account, or by an HCB reimbursement that "covers" it).
--   * Transfers between the team's own accounts never count as spending or income.

create table fin_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('hcb', 'bank', 'cash')),
  -- HCB organization id or slug (e.g. org_7Xu7K8 or 26581-tundra-tech); letters, digits, - and _ only.
  hcb_org text check (hcb_org ~ '^[A-Za-z0-9_-]{2,80}$'),
  opening_balance numeric(12, 2) not null default 0,
  hcb_balance numeric(12, 2),
  hcb_synced_at timestamptz,
  -- Next history page to import (null once all of HCB's history is in).
  hcb_backfill_page int default 1,
  hcb_error text,
  archived boolean not null default false,
  -- The HCB account set up in the setup wizard (Finances > HCB organization); its organization is changed there.
  from_wizard boolean not null default false,
  created_at timestamptz not null default now(),
  check (kind <> 'hcb' or hcb_org is not null)
);
create unique index fin_accounts_wizard_idx on fin_accounts (from_wizard) where from_wizard;

create table fin_transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid references fin_accounts (id) on delete cascade,
  amount numeric(12, 2) not null check (amount <> 0),
  date date not null default current_date,
  memo text check (char_length(memo) <= 300),
  category text check (char_length(category) <= 60),
  note text check (char_length(note) <= 1000),
  team_id uuid references teams (id) on delete set null,
  source text not null default 'manual' check (source in ('manual', 'hcb', 'purchase')),
  expected boolean not null default false,
  is_transfer boolean not null default false,
  hcb_id text unique,
  hcb_type text,
  pending boolean not null default false,
  receipt_missing boolean,
  purchase_id uuid,
  paid_by uuid references profiles (id) on delete set null,
  reimbursed_at date,
  reimbursed_account_id uuid references fin_accounts (id) on delete set null,
  covers uuid references fin_transactions (id) on delete set null,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (account_id is not null or paid_by is not null),
  check (paid_by is null or amount < 0)
);
create index fin_transactions_account_idx on fin_transactions (account_id, date desc);
create index fin_transactions_purchase_idx on fin_transactions (purchase_id) where purchase_id is not null;

create table fin_budgets (
  id uuid primary key default gen_random_uuid(),
  season text not null default teamhub_season(),
  category text not null check (char_length(category) between 1 and 60),
  amount numeric(12, 2) not null check (amount >= 0),
  unique (season, category)
);

-- Outstanding requests to HCB (pg_net answers asynchronously; fin_hcb_collect reads the answers).
create table fin_hcb_requests (
  request_id bigint primary key,
  account_id uuid not null references fin_accounts (id) on delete cascade,
  what text not null check (what in ('org', 'transactions')),
  page int not null default 1,
  created_at timestamptz not null default now()
);

-- FTC seasons start in August/September: 2026-10-03 → '2026–27' (same rule as the app's default season label).
create or replace function fin_season_of(d date) returns text
language sql immutable as $$
  select y::text || '–' || lpad(((y + 1) % 100)::text, 2, '0')
  from (select case when extract(month from d) >= 8 then extract(year from d)::int else extract(year from d)::int - 1 end y) s
$$;

-- Guard: people never write HCB data; an HCB account only takes "expected" rows; reimbursement and matching fields
-- belong to whoever manages finances. The HCB import (security definer, run as the owner) is not limited.
create or replace function fin_tx_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  acct_kind text;
  manager boolean;
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  manager := teamhub_can('finance.manage', null);
  if tg_op = 'INSERT' then
    if new.source = 'hcb' or new.hcb_id is not null or new.covers is not null then
      raise exception 'HCB transactions are copied from HCB automatically' using errcode = '42501';
    end if;
    new.created_by := auth.uid();
    new.pending := false;
    new.hcb_type := null;
    new.receipt_missing := null;
    if not manager then new.reimbursed_at := null; new.reimbursed_account_id := null; end if;
  else
    if old.source = 'hcb' then
      -- HCB's facts stay as HCB reported them; people only sort them.
      new.account_id := old.account_id; new.amount := old.amount; new.date := old.date; new.memo := old.memo;
      new.source := old.source; new.hcb_id := old.hcb_id; new.hcb_type := old.hcb_type; new.pending := old.pending;
      new.receipt_missing := old.receipt_missing; new.covers := old.covers; new.expected := false; new.paid_by := old.paid_by;
    end if;
    if not manager and (new.reimbursed_at is distinct from old.reimbursed_at or new.reimbursed_account_id is distinct from old.reimbursed_account_id) then
      raise exception 'Only people who manage finances can mark reimbursements' using errcode = '42501';
    end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  if new.account_id is not null then
    select kind into acct_kind from fin_accounts where id = new.account_id;
    -- Recorded against HCB by hand = waiting for the real HCB charge; it never counts on its own.
    if acct_kind = 'hcb' and new.source <> 'hcb' then new.expected := true; else new.expected := false; end if;
  else
    new.expected := false;
  end if;
  if new.reimbursed_account_id is not null and new.reimbursed_at is null then new.reimbursed_at := current_date; end if;
  return new;
end $$;
create trigger fin_transactions_guard before insert or update on fin_transactions for each row execute function fin_tx_guard();

-- Someone asking to be paid back notifies the people who manage finances.
create or replace function fin_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.paid_by is not null and new.paid_by = new.created_by and new.reimbursed_at is null then
    perform teamhub_notify(array(select teamhub_users_with('finance.manage', null)), 'finance.claim', 'finance:transaction:' || new.id);
  end if;
  return new;
end $$;
create trigger fin_transactions_notify after insert on fin_transactions for each row execute function fin_after_insert();

-- Copy a page of HCB transactions in (new ones added, known ones refreshed). Returns how many items HCB sent.
create or replace function fin_hcb_ingest(p_account uuid, p_items jsonb, p_page int default 1) returns int
language plpgsql security definer set search_path = public as $$
declare
  n int := coalesce(jsonb_array_length(p_items), 0);
begin
  insert into fin_transactions (account_id, amount, date, memo, category, source, hcb_id, hcb_type, pending, receipt_missing)
  select p_account, (i ->> 'amount_cents')::numeric / 100, (i ->> 'date')::date, left(i ->> 'memo', 300),
         case i ->> 'type' when 'donation' then 'Donations' when 'hcb_fee' then 'Bank and HCB fees' end,
         'hcb', i ->> 'id', left(i ->> 'type', 40), coalesce((i ->> 'pending')::boolean, false), (i -> 'receipts' ->> 'missing')::boolean
  from jsonb_array_elements(coalesce(p_items, '[]')) i
  where coalesce((i ->> 'amount_cents')::numeric, 0) <> 0 and i ->> 'id' is not null and i ->> 'date' is not null
  on conflict (hcb_id) do update set
    amount = excluded.amount, date = excluded.date, memo = excluded.memo, hcb_type = excluded.hcb_type,
    pending = excluded.pending, receipt_missing = excluded.receipt_missing;
  -- A pending charge can come back under a new id once it settles: drop pending rows HCB no longer lists, first
  -- carrying anything people added (category, note, team, purchase) over to the settled charge with the same amount.
  if p_page = 1 and n > 0 then
    update fin_transactions s set category = coalesce(s.category, p.category), note = coalesce(s.note, p.note),
      team_id = coalesce(s.team_id, p.team_id), purchase_id = coalesce(s.purchase_id, p.purchase_id)
    from fin_transactions p
    where p.account_id = p_account and p.source = 'hcb' and p.pending
      and not exists (select 1 from jsonb_array_elements(p_items) i where i ->> 'id' = p.hcb_id)
      and p.date >= (select min((i ->> 'date')::date) from jsonb_array_elements(p_items) i)
      and s.id = (select x.id from fin_transactions x
                  where x.account_id = p_account and x.source = 'hcb' and not x.pending and x.amount = p.amount
                    and x.date between p.date - 1 and p.date + 10 and x.category is null and x.purchase_id is null
                  order by x.date, x.id limit 1);
    delete from fin_transactions t
    where t.account_id = p_account and t.source = 'hcb' and t.pending
      and t.date >= (select min((i ->> 'date')::date) from jsonb_array_elements(p_items) i)
      and not exists (select 1 from jsonb_array_elements(p_items) i where i ->> 'id' = t.hcb_id);
  end if;
  perform fin_auto_match(p_account);
  return n;
end $$;

-- Merge an expected purchase into its HCB charge, or mark an out-of-pocket expense paid back by an HCB reimbursement.
create or replace function fin_link(p_hcb uuid, p_target uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  h fin_transactions;
  t fin_transactions;
begin
  select * into h from fin_transactions where id = p_hcb for update;
  select * into t from fin_transactions where id = p_target for update;
  if h.id is null or t.id is null or h.source <> 'hcb' then raise exception 'Pick an HCB transaction to match' using errcode = '22023'; end if;
  if h.pending then raise exception 'Wait until HCB finishes processing this charge' using errcode = '22023'; end if;
  if h.covers is not null or (h.purchase_id is not null and t.expected) then raise exception 'That HCB transaction is already matched' using errcode = '22023'; end if;
  if t.expected then
    if t.account_id is distinct from h.account_id then raise exception 'They are on different accounts' using errcode = '22023'; end if;
    update fin_transactions set purchase_id = t.purchase_id, category = coalesce(t.category, h.category),
      note = coalesce(t.note, h.note), team_id = coalesce(t.team_id, h.team_id)
    where id = h.id;
    delete from fin_transactions where id = t.id;
  elsif t.paid_by is not null and t.reimbursed_at is null then
    update fin_transactions set covers = t.id, category = coalesce(h.category, t.category) where id = h.id;
    update fin_transactions set reimbursed_at = h.date, reimbursed_account_id = h.account_id where id = t.id;
  else
    raise exception 'Only a purchase waiting for its HCB charge, or money owed back, can be matched' using errcode = '22023';
  end if;
end $$;

-- Matches made automatically: an expected purchase and a settled HCB charge with the same amount, the charge on or up
-- to 3 weeks after the purchase was recorded (or 3 days before), when each is the other's only possible match.
create or replace function fin_auto_match(p_account uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  pair record;
  done int := 0;
begin
  for pair in
    with cand as (
      select e.id e_id, h.id h_id
      from fin_transactions e
      join fin_transactions h on h.account_id = e.account_id and h.source = 'hcb' and not h.pending
        and h.purchase_id is null and h.covers is null and h.amount = e.amount
        and h.date between e.date - 3 and e.date + 21
      where e.account_id = p_account and e.expected
    )
    select c.e_id, c.h_id from cand c
    where (select count(*) from cand x where x.e_id = c.e_id) = 1 and (select count(*) from cand x where x.h_id = c.h_id) = 1
  loop
    perform fin_link(pair.h_id, pair.e_id);
    done := done + 1;
  end loop;
  return done;
end $$;

-- Ask HCB for an account's balance and a page of transactions (answers are read by fin_hcb_collect).
create or replace function fin_hcb_request(p_account uuid, p_what text, p_page int default 1) returns void
language plpgsql security definer set search_path = public as $$
declare
  a fin_accounts;
  rid bigint;
begin
  select * into a from fin_accounts where id = p_account;
  if a.id is null or a.kind <> 'hcb' or a.archived then return; end if;
  if not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'net' and p.proname = 'http_get') then
    update fin_accounts set hcb_error = 'This database can''t reach HCB: turn on the pg_net extension in Supabase.' where id = p_account;
    return;
  end if;
  execute 'select net.http_get(url := $1, headers := $2, timeout_milliseconds := 15000)' into rid
    using 'https://hcb.hackclub.com/api/v3/organizations/' || a.hcb_org
            || case when p_what = 'org' then '' else '/transactions?per_page=100&page=' || p_page end,
          jsonb_build_object('Accept', 'application/json');
  insert into fin_hcb_requests (request_id, account_id, what, page) values (rid, p_account, p_what, p_page);
exception when others then
  update fin_accounts set hcb_error = 'Could not ask HCB: ' || left(sqlerrm, 200) where id = p_account;
end $$;

-- Every HCB account: balance + the newest 100 transactions, or the next page of history while catching up.
create or replace function fin_hcb_sync() returns void
language plpgsql security definer set search_path = public as $$
declare
  a fin_accounts;
begin
  for a in select * from fin_accounts where kind = 'hcb' and not archived loop
    -- Don't pile up requests when answers are slow.
    continue when exists (select 1 from fin_hcb_requests r where r.account_id = a.id and r.created_at > now() - interval '2 minutes');
    perform fin_hcb_request(a.id, 'org');
    perform fin_hcb_request(a.id, 'transactions', coalesce(a.hcb_backfill_page, 1));
  end loop;
end $$;

-- Read HCB's answers that have arrived and copy them in.
create or replace function fin_hcb_collect() returns int
language plpgsql security definer set search_path = public as $$
declare
  q fin_hcb_requests;
  st int;
  body text;
  timed_out boolean;
  err text;
  doc jsonb;
  n int;
  handled int := 0;
begin
  if not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'net' and c.relname = '_http_response') then
    return 0;
  end if;
  for q in select * from fin_hcb_requests order by created_at loop
    st := null; body := null; timed_out := null; err := null;
    execute 'select status_code, content::text, timed_out, error_msg from net._http_response where id = $1'
      into st, body, timed_out, err using q.request_id;
    if st is null and coalesce(timed_out, false) = false and err is null then
      -- No answer yet; give up after 10 minutes.
      if q.created_at < now() - interval '10 minutes' then delete from fin_hcb_requests where request_id = q.request_id; end if;
      continue;
    end if;
    delete from fin_hcb_requests where request_id = q.request_id;
    handled := handled + 1;
    begin
      if st <> 200 or body is null then
        update fin_accounts set hcb_error = case
          when st = 404 then 'HCB doesn''t know that organization, or its transparency mode is off.'
          when timed_out then 'HCB took too long to answer. It will try again.'
          else 'HCB answered with an error (' || coalesce(st::text, left(err, 120), 'no answer') || '). It will try again.' end
        where id = q.account_id;
        continue;
      end if;
      doc := body::jsonb;
      if q.what = 'org' then
        update fin_accounts set hcb_balance = (doc -> 'balances' ->> 'balance_cents')::numeric / 100, hcb_synced_at = now(), hcb_error = null
        where id = q.account_id;
      else
        n := fin_hcb_ingest(q.account_id, doc, q.page);
        update fin_accounts set hcb_error = null, hcb_synced_at = now(),
          hcb_backfill_page = case when hcb_backfill_page = q.page then (case when n >= 100 then q.page + 1 end) else hcb_backfill_page end
        where id = q.account_id;
        -- Still catching up on history: ask for the next page right away.
        if n >= 100 and exists (select 1 from fin_accounts where id = q.account_id and hcb_backfill_page = q.page + 1) then
          perform fin_hcb_request(q.account_id, 'transactions', q.page + 1);
        end if;
      end if;
    exception when others then
      update fin_accounts set hcb_error = 'Could not read HCB''s answer: ' || left(sqlerrm, 200) where id = q.account_id;
    end;
  end loop;
  return handled;
end $$;

-- "Sync now" (people who manage finances) and "pick up answers" (anyone who can see finances).
create or replace function fin_sync_now() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not teamhub_can('finance.manage', null) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform fin_hcb_collect();
  delete from fin_hcb_requests where created_at < now() - interval '2 minutes';
  perform fin_hcb_sync();
end $$;

create or replace function fin_collect_now() returns int
language plpgsql security definer set search_path = public as $$
begin
  if not teamhub_can('finance.view_summary', null) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return fin_hcb_collect();
end $$;

create or replace function fin_match(p_hcb uuid, p_target uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not teamhub_can('finance.manage', null) then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform fin_link(p_hcb, p_target);
end $$;

-- Undo a match: an HCB reimbursement stops covering the expense; a merged purchase goes back to waiting.
create or replace function fin_unmatch(p_hcb uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  h fin_transactions;
begin
  if not teamhub_can('finance.manage', null) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into h from fin_transactions where id = p_hcb and source = 'hcb' for update;
  if h.id is null then return; end if;
  if h.covers is not null then
    update fin_transactions set reimbursed_at = null, reimbursed_account_id = null where id = h.covers;
    update fin_transactions set covers = null where id = h.id;
  elsif h.purchase_id is not null then
    insert into fin_transactions (account_id, amount, date, category, note, team_id, source, expected, purchase_id, created_by)
    values (h.account_id, h.amount, h.date, h.category, h.note, h.team_id, 'purchase', true, h.purchase_id, auth.uid());
    update fin_transactions set purchase_id = null where id = h.id;
  end if;
end $$;

-- Balances and budgets for everyone allowed to see totals (they may not see individual transactions).
create or replace function fin_overview(p_season text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s text := coalesce(p_season, teamhub_season());
begin
  if not teamhub_can('finance.view_summary', null) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'season', s,
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'kind', a.kind, 'synced_at', a.hcb_synced_at, 'error', a.hcb_error,
        'catching_up', a.kind = 'hcb' and a.hcb_backfill_page is not null,
        'balance', case when a.kind = 'hcb' then a.hcb_balance else a.opening_balance
          + coalesce((select sum(t.amount) from fin_transactions t where t.account_id = a.id and not t.expected), 0)
          + coalesce((select sum(t.amount) from fin_transactions t where t.reimbursed_account_id = a.id and t.paid_by is not null), 0) end,
        'waiting', coalesce((select sum(t.amount) from fin_transactions t where t.account_id = a.id and t.expected), 0)
      ) order by a.kind = 'hcb' desc, a.name)
      from fin_accounts a where not a.archived), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('category', c.category, 'budget', c.budget, 'spent', c.spent, 'received', c.received) order by c.category)
      from (
        select coalesce(x.category, b.category) category, b.amount budget, coalesce(x.spent, 0) spent, coalesce(x.received, 0) received
        from (
          select coalesce(t.category, 'Uncategorized') category,
                 -sum(t.amount) filter (where t.amount < 0) spent, sum(t.amount) filter (where t.amount > 0) received
          from fin_transactions t
          where not t.expected and t.covers is null and not t.is_transfer and fin_season_of(t.date) = s
          group by 1
        ) x full join (select category, amount from fin_budgets where season = s) b on b.category = x.category
      ) c), '[]'::jsonb),
    'owed', coalesce((select -sum(t.amount) from fin_transactions t where t.paid_by is not null and t.reimbursed_at is null), 0),
    'owed_count', (select count(*) from fin_transactions t where t.paid_by is not null and t.reimbursed_at is null)
  );
end $$;

-- Applies the wizard's HCB setting on every database update (called from policies.sql). Setting it creates or updates
-- the HCB account; changing the organization starts a fresh import; clearing it archives the account, keeping history.
create or replace function fin_apply_hcb_setting(p_org text, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  a fin_accounts;
  org text := nullif(btrim(coalesce(p_org, '')), '');
begin
  select * into a from fin_accounts where from_wizard;
  if org is null then
    if a.id is not null and not a.archived then update fin_accounts set archived = true where id = a.id; end if;
    return;
  end if;
  if a.id is null then
    insert into fin_accounts (name, kind, hcb_org, from_wizard) values (coalesce(nullif(btrim(p_name), ''), 'HCB'), 'hcb', org, true);
  else
    update fin_accounts set
      name = coalesce(nullif(btrim(p_name), ''), name), archived = false, hcb_org = org,
      hcb_backfill_page = case when hcb_org is distinct from org then 1 else hcb_backfill_page end,
      hcb_error = case when hcb_org is distinct from org then null else hcb_error end
    where id = a.id;
  end if;
end $$;
