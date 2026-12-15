import { Link } from 'react-router';
import { Wrench } from 'lucide-react';
import { Card, CardHeader } from '@teamhub/ui';
import { useRows } from '@teamhub/sdk';

const SEVERITY = ['', 'Minor', 'Major', 'Critical'];

/** Home card: open repairs, worst first. Also made for the practice TV's team board. */
export default function OpenRepairs({ teamId }: { teamId: string | null }) {
  const issues = useRows<{
    id: string;
    team_id: string | null;
    title: string;
    severity: number;
    subsystem_text: string | null;
  }>(['repairs', 'open'], (sb) =>
    sb
      .from('rep_issues')
      .select('id, team_id, title, severity, subsystem_text')
      .eq('status', 'open')
      .order('severity', { ascending: false })
      .order('happened_at', { ascending: false })
      .limit(50),
  );
  const open = (issues.data ?? []).filter((i) => !teamId || !i.team_id || i.team_id === teamId).slice(0, 6);
  if (!open.length) return null;
  return (
    <Card>
      <CardHeader
        icon={<Wrench className="size-4" />}
        title="Open repairs"
        action={
          <Link to="/repairs" className="text-[12px] font-medium text-accent">
            All repairs
          </Link>
        }
      />
      <ul className="space-y-1 px-2 pb-3">
        {open.map((i) => (
          <li key={i.id}>
            <Link
              to={`/repairs?item=${i.id}`}
              className="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-bg-subtle"
            >
              <span
                className={`h-8 w-1 shrink-0 rounded-full ${i.severity >= 3 ? 'bg-danger' : i.severity === 2 ? 'bg-warning' : 'bg-border'}`}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{i.title}</span>
                <span className="block truncate text-[12px] text-muted">
                  {[SEVERITY[i.severity], i.subsystem_text].filter(Boolean).join(' · ')}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
