import { Link } from 'react-router';
import { Timer } from 'lucide-react';
import { Card, CardHeader } from '@teamhub/ui';
import { useRows } from '@teamhub/sdk';

/** Home card: the last seven days of practice runs (how many, best, average). Also made for the practice TV's team board. */
export default function ThisWeek({ teamId }: { teamId: string | null }) {
  const from = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
  const runs = useRows<{ team_id: string | null; score: number }>(['driver-practice', 'week', from], (sb) =>
    sb.from('drv_runs').select('team_id, score').gte('date', from).not('score', 'is', null),
  );
  const scores = (runs.data ?? []).filter((r) => !teamId || r.team_id === teamId).map((r) => r.score);
  if (!scores.length) return null;
  const stats: [string, number][] = [
    ['Runs', scores.length],
    ['Best', Math.max(...scores)],
    ['Average', Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)],
  ];
  return (
    <Card>
      <CardHeader
        icon={<Timer className="size-4" />}
        title="This week's practice"
        action={
          <Link to="/driver-practice" className="text-[12px] font-medium text-accent">
            Practice
          </Link>
        }
      />
      <div className="grid grid-cols-3 gap-2 px-4 pb-4 text-center">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-md bg-bg-subtle py-2">
            <p className="tabular text-[22px] font-bold">{value}</p>
            <p className="text-[11.5px] uppercase tracking-wide text-muted">{label}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
