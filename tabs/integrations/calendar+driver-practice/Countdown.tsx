import { useQuery } from '@tanstack/react-query';
import { useSupabase } from '@teamhub/sdk';

/** "12 days to League Meet 3": the next competition on the calendar, in the board's big type. Reads only. */
export default function Countdown({ teamId }: { teamId: string | null }) {
  const sb = useSupabase();
  const q = useQuery({
    queryKey: ['calendar', 'next-competition', teamId],
    refetchInterval: 60 * 60_000,
    queryFn: async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      let r = sb
        .from('cal_events')
        .select('title, starts_at')
        .eq('kind', 'competition')
        .gte('starts_at', today.toISOString());
      if (teamId) r = r.or(`team_id.eq.${teamId},team_id.is.null`);
      const { data, error } = await r.order('starts_at').limit(1);
      if (error) throw error;
      return (data?.[0] as { title: string; starts_at: string } | undefined) ?? null;
    },
  });
  if (!q.data) return null;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date(q.data.starts_at)) - day(new Date())) / 86_400_000);
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-[1.6vw] py-[1.6vh]">
      <p className="text-[min(1.5vw,2.3vh)] font-semibold uppercase tracking-[0.16em] text-white/50">
        Next competition
      </p>
      <p className="mt-1 text-[min(4.4vw,7vh)] font-bold leading-none text-white">
        {days <= 0 ? 'Today!' : days === 1 ? 'Tomorrow' : `${days} days`}
      </p>
      <p className="mt-1 truncate text-[min(1.9vw,2.9vh)] text-white/75">{q.data.title}</p>
    </div>
  );
}
