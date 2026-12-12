# Finances

**Purpose:** track where the team’s money is, what it was spent on, and who is owed money back.

- **Accounts:** HCB (synced automatically), school or bank accounts, and cash. Each shows its balance.
- **HCB, set up in the setup wizard:** enter your HCB organization under **Edit > Tabs > Finances**. Every 15 minutes the
  database copies your HCB balance and transactions from HCB’s public transparency API (read-only; no token, nothing
  is ever sent to HCB). Your HCB organization must have Transparency mode on. Donations and HCB fees are categorized
  automatically; charges that are still processing are replaced when they settle, keeping any category you gave them.
  Managers can press **Sync HCB** to update right away.
- **Transactions:** money in and out with date, description, category and note. HCB’s amount, date and description
  can’t be edited, only sorted. Moving money between your own accounts is marked as a transfer and never counts as
  spending.
- **Budgets (optional):** an amount per category per season, with how much is spent. Everyone who can see totals sees
  how much is left.
- **Reimbursements:** anyone can ask to be paid back for something they bought with their own money. Managers are
  notified, then mark it paid from the school account or cash, or match it to an HCB reimbursement so it isn’t
  counted twice.
- **With Purchase Requests:** an ordered request gets **Record cost** (total, and paid from HCB, another account or a
  person). Paid with HCB, it waits for the HCB charge and matches it by itself when exactly one charge has that
  amount; otherwise match it in Transactions.

**Not for:** asking for something to be bought (Purchase Requests), sponsor relationships (Sponsors CRM), collecting
money (use HCB donations or your school). Never type card or bank account numbers.

**Permissions (change them in the setup wizard):** see balances and budgets left (everyone), see every transaction
(Mentors, Treasurer), record and sort money, budgets, accounts and reimbursements (Mentors, Treasurer). People always
see their own reimbursement requests.

**How money is counted:** see the comment at the top of `migrations/001_init.sql`.
