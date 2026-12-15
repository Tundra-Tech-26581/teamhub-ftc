import { Link } from 'react-router';
import { Pin } from 'lucide-react';
import { Card, CardHeader } from '@teamhub/ui';
import { useRows } from '@teamhub/sdk';

/** Home card: pinned announcements with the start of their text. Also made for the practice TV's team board. */
export default function Pinned({ teamId }: { teamId: string | null }) {
  const posts = useRows<{ id: string; team_id: string | null; title: string; body: string }>(
    ['announcements', 'pinned'],
    (sb) =>
      sb
        .from('ann_posts')
        .select('id, team_id, title, body')
        .eq('pinned', true)
        .order('created_at', { ascending: false })
        .limit(10),
  );
  const list = (posts.data ?? []).filter((p) => !teamId || !p.team_id || p.team_id === teamId).slice(0, 3);
  if (!list.length) return null;
  return (
    <Card>
      <CardHeader
        icon={<Pin className="size-4" />}
        title="Pinned announcements"
        action={
          <Link to="/announcements" className="text-[12px] font-medium text-accent">
            All
          </Link>
        }
      />
      <div className="space-y-3 px-4 pb-4">
        {list.map((p) => (
          <Link key={p.id} to={`/announcements?item=${p.id}`} className="block rounded-md hover:bg-bg-subtle">
            <p className="text-[14px] font-semibold">{p.title}</p>
            {p.body && (
              <p className="line-clamp-3 text-[13px] text-muted">{p.body.replace(/[#*_>`]/g, '')}</p>
            )}
          </Link>
        ))}
      </div>
    </Card>
  );
}
