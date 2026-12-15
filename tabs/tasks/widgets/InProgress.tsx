import { Link } from 'react-router';
import { ListTodo } from 'lucide-react';
import { Card, CardHeader, DueDate, dueBucket } from '@teamhub/ui';
import { useStatusLabels, useTasks } from '../ui/data';

/** Home card: what the team is working on and what's due within a week, for everyone (not just your own tasks). */
export default function InProgress({ teamId }: { teamId: string | null }) {
  const tasks = useTasks();
  const labels = useStatusLabels();
  const list = (tasks.data ?? [])
    .filter((t) => t.status !== 'done' && (!teamId || !t.team_id || t.team_id === teamId))
    .filter((t) => t.status === 'doing' || ['overdue', 'today', 'week'].includes(dueBucket(t.due)))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'))
    .slice(0, 8);
  if (!list.length) return null;
  return (
    <Card>
      <CardHeader
        icon={<ListTodo className="size-4" />}
        title="Team tasks in progress and due soon"
        action={
          <Link to="/tasks" className="text-[12px] font-medium text-accent">
            All tasks
          </Link>
        }
      />
      <ul className="space-y-1 px-2 pb-3">
        {list.map((t) => (
          <li key={t.id}>
            <Link
              to={`/tasks?item=${t.id}`}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-bg-subtle"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{t.title}</span>
                <span className="block text-[12px] text-muted">{labels[t.status]}</span>
              </span>
              {t.due && <DueDate date={t.due} />}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
