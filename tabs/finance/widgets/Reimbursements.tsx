import { Link } from 'react-router';
import { HandCoins } from 'lucide-react';
import { Card, CardHeader } from '@teamhub/ui';
import { PersonName, useCan } from '@teamhub/sdk';
import { money, useTransactions } from '../ui/data';

/** Today strip for people who manage finances: who is waiting to be paid back. */
export default function Reimbursements() {
  const canManage = useCan('finance.manage');
  const tx = useTransactions();
  const owed = (tx.data ?? []).filter((t) => t.paid_by && !t.reimbursed_at);
  if (!canManage || !owed.length) return null;
  const total = -owed.reduce((s, t) => s + Number(t.amount), 0);
  return (
    <Card>
      <CardHeader
        icon={<HandCoins className="size-4" />}
        title={`${money(total)} owed back to team members`}
        action={
          <Link to="/finance" className="text-[12px] font-medium text-accent">
            Review
          </Link>
        }
      />
      <ul className="space-y-1 px-4 pb-4 text-[13px]">
        {owed.slice(0, 4).map((t) => (
          <li key={t.id} className="flex gap-2">
            <span className="min-w-0 flex-1 truncate">
              <PersonName id={t.paid_by} />: {t.memo}
            </span>
            <span className="tabular">{money(-t.amount)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
