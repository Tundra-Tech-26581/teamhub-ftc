import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, withModules, type TestDb } from '../../tools/tests/db/harness';

const hcb = (id: string, cents: number, date: string, type = 'card_charge', pending = false) => ({ id, amount_cents: cents, date, type, pending, memo: `${type} ${id}`, receipts: { count: 0, missing: true } });

describe('finances', () => {
  let db: TestDb;
  let mentor: string, treasurer: string, member: string;
  let bank: string, hcbAcct: string;
  const overview = async (who: string) => (await db.as(who, `select fin_overview('2026–27') o`))[0].o;

  beforeAll(async () => {
    db = await createTestDb();
    await db.applyConfig(withModules(['finance'], { positions: [{ id: 'pos_treasurer', name: 'Treasurer', grantsPermissions: true }] }), true);
    mentor = await db.user('Mentor', { [TEAM_A]: 'mentor' });
    treasurer = await db.user('Treasurer', { [TEAM_A]: 'member' }, { positions: ['pos_treasurer'] });
    member = await db.user('Member', { [TEAM_A]: 'member' });
  });

  it('only managers set up accounts; everyone with totals sees balances but not transactions', async () => {
    expect(await db.denied(member, `insert into fin_accounts (name, kind) values ('Mine', 'cash') returning id`)).toBe(true);
    [{ id: bank }] = await db.as(treasurer, `insert into fin_accounts (name, kind, opening_balance) values ('School account', 'bank', 500) returning id`);
    [{ id: hcbAcct }] = await db.as(mentor, `insert into fin_accounts (name, kind, hcb_org) values ('HCB', 'hcb', 'org_7Xu7K8') returning id`);
    expect(await db.denied(mentor, `insert into fin_accounts (name, kind, hcb_org) values ('Bad', 'hcb', 'x/../evil') returning id`)).toBe(true);
    await db.as(treasurer, `insert into fin_transactions (account_id, amount, date, category) values ($1, -120, '2026-10-01', 'Parts and materials')`, [bank]);
    expect(await db.as(member, `select * from fin_transactions`)).toEqual([]);
    const o = await overview(member);
    expect(o.accounts.find((a: { id: string }) => a.id === bank).balance).toBe(380);
    expect(o.categories).toEqual([{ category: 'Parts and materials', budget: null, spent: 120, received: 0 }]);
    expect(await db.denied(null, `select fin_overview()`)).toBe(true);
  });

  it('HCB rows only come from the sync, keep HCB’s facts, and replace pending charges that settle', async () => {
    expect(await db.denied(mentor, `insert into fin_transactions (account_id, amount, source, hcb_id) values ($1, -5, 'hcb', 'txn_fake') returning id`, [hcbAcct])).toBe(true);
    expect(await db.denied(mentor, `select fin_hcb_ingest($1, '[]'::jsonb, 1)`, [hcbAcct])).toBe(true);
    await db.admin(`select fin_hcb_ingest($1, $2::jsonb, 1)`, [hcbAcct, JSON.stringify([hcb('txn_don', 25000, '2026-09-20', 'donation'), hcb('txn_pend', -4999, '2026-10-05', 'card_charge', true)])]);
    const rows = await db.as(mentor, `select hcb_id, amount::float a, category, pending from fin_transactions where source = 'hcb' order by hcb_id`);
    expect(rows).toEqual([
      { hcb_id: 'txn_don', a: 250, category: 'Donations', pending: false },
      { hcb_id: 'txn_pend', a: -49.99, category: null, pending: true },
    ]);
    // People can sort HCB rows but not change what HCB reported, and can't delete them.
    await db.as(mentor, `update fin_transactions set amount = 1, category = 'Parts and materials' where hcb_id = 'txn_pend'`);
    expect((await db.admin(`select amount::float a, category from fin_transactions where hcb_id = 'txn_pend'`))[0]).toEqual({ a: -49.99, category: 'Parts and materials' });
    expect(await db.denied(mentor, `delete from fin_transactions where hcb_id = 'txn_pend' returning id`)).toBe(true);
    // The pending charge settles under a new id: the stale pending row goes away.
    await db.admin(`select fin_hcb_ingest($1, $2::jsonb, 1)`, [hcbAcct, JSON.stringify([hcb('txn_settled', -4999, '2026-10-06'), hcb('txn_don', 25000, '2026-09-20', 'donation')])]);
    expect((await db.admin(`select hcb_id from fin_transactions where source = 'hcb' order by hcb_id`)).map((r) => r.hcb_id)).toEqual(['txn_don', 'txn_settled']);
    // …and the category someone gave the pending charge moves to the settled one.
    expect((await db.admin(`select category from fin_transactions where hcb_id = 'txn_settled'`))[0].category).toBe('Parts and materials');
  });

  it('a purchase paid with HCB waits, then merges into its HCB charge automatically (and can be undone)', async () => {
    const pid = '11111111-2222-4333-8444-555555555555';
    await db.as(mentor, `insert into fin_transactions (account_id, amount, date, category, source, purchase_id) values ($1, -89.50, '2026-10-10', 'Parts and materials', 'purchase', $2)`, [hcbAcct, pid]);
    expect((await db.admin(`select expected from fin_transactions where purchase_id = $1`, [pid]))[0].expected).toBe(true);
    expect((await overview(mentor)).accounts.find((a: { id: string }) => a.id === hcbAcct).waiting).toBe(-89.5);
    await db.admin(`select fin_hcb_ingest($1, $2::jsonb, 1)`, [hcbAcct, JSON.stringify([hcb('txn_gobilda', -8950, '2026-10-12')])]);
    const merged = await db.admin(`select hcb_id, source, category, expected from fin_transactions where purchase_id = $1`, [pid]);
    expect(merged).toEqual([{ hcb_id: 'txn_gobilda', source: 'hcb', category: 'Parts and materials', expected: false }]);
    // Undo puts the purchase back to waiting; matching by hand links it again.
    const [{ id: h }] = await db.admin(`select id from fin_transactions where hcb_id = 'txn_gobilda'`);
    expect(await db.denied(member, `select fin_unmatch($1)`, [h])).toBe(true);
    await db.as(mentor, `select fin_unmatch($1)`, [h]);
    const [{ id: e }] = await db.admin(`select id from fin_transactions where purchase_id = $1 and expected`, [pid]);
    await db.as(treasurer, `select fin_match($1, $2)`, [h, e]);
    expect((await db.admin(`select count(*)::int n from fin_transactions where purchase_id = $1`, [pid]))[0].n).toBe(1);
  });

  it('two charges of the same amount are left for a person to match', async () => {
    await db.as(mentor, `insert into fin_transactions (account_id, amount, date, source) values ($1, -20, '2026-10-20', 'purchase')`, [hcbAcct]);
    await db.admin(`select fin_hcb_ingest($1, $2::jsonb, 1)`, [hcbAcct, JSON.stringify([hcb('txn_a', -2000, '2026-10-21'), hcb('txn_b', -2000, '2026-10-22')])]);
    expect((await db.admin(`select count(*)::int n from fin_transactions where expected and amount = -20`))[0].n).toBe(1);
  });

  it('people ask to be paid back; managers are notified and mark it paid; budgets and transfers', async () => {
    expect(await db.denied(member, `insert into fin_transactions (account_id, amount, paid_by) values ($1, -10, $2) returning id`, [bank, member])).toBe(true);
    const [{ id: claim }] = await db.as(member, `insert into fin_transactions (amount, date, memo, category, paid_by, reimbursed_at) values (-35, '2026-11-01', 'Zip ties', 'Parts and materials', $1, '2026-11-02') returning id`, [member]);
    expect((await db.admin(`select reimbursed_at from fin_transactions where id = $1`, [claim]))[0].reimbursed_at).toBeNull();
    expect((await db.as(mentor, `select type from notifications`)).map((n) => n.type)).toContain('finance.claim');
    expect((await db.as(member, `select memo from fin_transactions`)).map((r) => r.memo)).toEqual(['Zip ties']);
    expect(await db.denied(member, `update fin_transactions set reimbursed_account_id = $1 where id = $2 returning id`, [bank, claim])).toBe(true);
    expect((await overview(member)).owed).toBe(35);
    // Paid back from the school account: that balance drops, nothing is owed, the spending counts once.
    await db.as(treasurer, `update fin_transactions set reimbursed_account_id = $1 where id = $2`, [bank, claim]);
    // Moving money between our own accounts is neither spending nor income.
    await db.as(treasurer, `insert into fin_transactions (account_id, amount, date, is_transfer, memo) values ($1, -100, '2026-11-03', true, 'To cash box')`, [bank]);
    await db.as(treasurer, `insert into fin_budgets (season, category, amount) values ('2026–27', 'Parts and materials', 1500)`);
    expect(await db.denied(member, `insert into fin_budgets (season, category, amount) values ('2026–27', 'Food', 10) returning id`)).toBe(true);
    const o = await overview(member);
    expect(o.owed).toBe(0);
    expect(o.accounts.find((a: { id: string }) => a.id === bank).balance).toBe(500 - 120 - 35 - 100);
    const parts = o.categories.find((c: { category: string }) => c.category === 'Parts and materials');
    // 120 (school) + 49.99 (HCB, sorted) + 89.50 (HCB purchase) + 35 (reimbursed claim)
    expect(parts).toEqual({ category: 'Parts and materials', budget: 1500, spent: 294.49, received: 0 });
    expect(o.categories.find((c: { category: string }) => c.category === 'Donations').received).toBe(250);
  });

  it('an HCB reimbursement covers the money owed instead of counting twice', async () => {
    const [{ id: claim }] = await db.as(member, `insert into fin_transactions (amount, date, memo, category, paid_by) values (-60, '2026-11-10', 'Pizza', 'Food', $1) returning id`, [member]);
    await db.admin(`select fin_hcb_ingest($1, $2::jsonb, 1)`, [hcbAcct, JSON.stringify([hcb('txn_reimb', -6000, '2026-11-12', 'reimbursement')])]);
    const [{ id: h }] = await db.admin(`select id from fin_transactions where hcb_id = 'txn_reimb'`);
    await db.as(mentor, `select fin_match($1, $2)`, [h, claim]);
    const food = (await overview(mentor)).categories.find((c: { category: string }) => c.category === 'Food');
    expect(food.spent).toBe(60);
    expect((await db.admin(`select reimbursed_account_id from fin_transactions where id = $1`, [claim]))[0].reimbursed_account_id).toBe(hcbAcct);
  });

  it('the HCB sync is not callable from the website, and Sync now needs permission', async () => {
    expect(await db.denied(mentor, `select fin_hcb_sync()`)).toBe(true);
    expect(await db.denied(mentor, `select fin_hcb_collect()`)).toBe(true);
    expect(await db.denied(member, `select fin_sync_now()`)).toBe(true);
    // No pg_net in the test database: Sync now records a clear message instead of failing.
    await db.as(mentor, `select fin_sync_now()`);
    expect((await db.admin(`select hcb_error from fin_accounts where id = $1`, [hcbAcct]))[0].hcb_error).toMatch(/pg_net/);
  });

  it('the HCB organization is set up from the wizard settings', async () => {
    const db2 = await createTestDb();
    const cfg = (org: string) => withModules([], { modules: { finance: { state: 'active', settings: { hcbOrganization: org, hcbAccountName: 'HCB' } } } });
    await db2.applyConfig(cfg('26581-tundra-tech'), true);
    expect(await db2.admin(`select name, kind, hcb_org, archived, hcb_backfill_page from fin_accounts`)).toEqual([
      { name: 'HCB', kind: 'hcb', hcb_org: '26581-tundra-tech', archived: false, hcb_backfill_page: 1 },
    ]);
    // Clearing it archives the account (history stays); setting it again brings it back.
    await db2.applyConfig(cfg(''));
    expect((await db2.admin(`select archived from fin_accounts`))[0].archived).toBe(true);
    await db2.applyConfig(cfg('org_7Xu7K8'));
    expect(await db2.admin(`select hcb_org, archived from fin_accounts`)).toEqual([{ hcb_org: 'org_7Xu7K8', archived: false }]);
  });

  it('seasons follow the FTC calendar', async () => {
    expect((await db.admin(`select fin_season_of('2026-10-03') a, fin_season_of('2027-07-31') b, fin_season_of('2027-08-01') c`))[0]).toEqual({ a: '2026–27', b: '2026–27', c: '2027–28' });
  });
});
