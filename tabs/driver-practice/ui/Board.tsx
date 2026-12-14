/**
 * Shop TV board (Tundra Tech customization, CUSTOMIZATIONS.md): what the practice TV shows between matches instead of
 * a bare waiting screen. A big clock, the countdown to the next competition, and a column of cards that scrolls slowly
 * when it doesn't fit: other tabs' Home cards (calendar, batteries, low stock…) plus a few made for the board (open
 * repairs, tasks in progress, pinned announcements, this week's practice). A practice match still takes over the TV
 * by itself. Each card only shows when its tab is turned on; which cards show is saved on this screen.
 */
import { Component, Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ListTodo, Megaphone, Timer, Wrench } from 'lucide-react';
import { Card, CardHeader, QRCode, formatDate, relativeDay } from '@teamhub/ui';
import { runtime, useSupabase } from '@teamhub/sdk';

export interface BoardCard {
  key: string;
  title: string;
  component: ComponentType<{ teamId: string | null }>;
}

/** Cards that make sense on a shared screen, in this order, when the screen hasn't picked its own. */
export const BOARD_DEFAULT = [
  'board:practice',
  'calendar:up-next',
  'events:next-event',
  'competition-day:next-match',
  'board:tasks',
  'board:repairs',
  'batteries:needs-charge',
  'board:announcements',
  'inventory:low',
  'manufacture:queue',
  'purchases:to-order',
];

const enabled = (id: string) => runtime().modules.some((m) => m.manifest.id === id);

/** Every card this screen could show: the board's own, then each turned-on tab's Home cards. */
export function boardCards(): BoardCard[] {
  const own: (BoardCard & { tab: string })[] = [
    { key: 'board:practice', title: "This week's practice", component: PracticeCard, tab: 'driver-practice' },
    { key: 'board:tasks', title: 'Tasks in progress', component: TasksCard, tab: 'tasks' },
    { key: 'board:repairs', title: 'Open repairs', component: RepairsCard, tab: 'repairs' },
    {
      key: 'board:announcements',
      title: 'Pinned announcements',
      component: AnnouncementsCard,
      tab: 'announcements',
    },
  ];
  const tabs: BoardCard[] = runtime().modules.flatMap((m) =>
    (m.client.widgets ?? []).map((w) => ({
      key: `${m.manifest.id}:${w.id}`,
      title: `${m.manifest.name}: ${w.title}`,
      component: w.component,
    })),
  );
  return [...own.filter((c) => enabled(c.tab)), ...tabs];
}

export function Board({
  teamId,
  cards,
  liveUrl,
  lastMatch,
}: {
  teamId: string | null;
  cards: string[];
  liveUrl: string;
  lastMatch: ReactNode;
}) {
  const all = new Map(boardCards().map((c) => [c.key, c]));
  const shown = cards.map((k) => all.get(k)).filter((c): c is BoardCard => !!c);
  const now = useClock();
  return (
    <div className="dark relative flex min-h-0 flex-1 gap-[3vw] px-[3vw] pb-[3vh] text-fg" data-board>
      <div className="flex w-[34%] shrink-0 flex-col justify-center gap-[3vh]">
        <div>
          <p className="tabular text-[min(11vw,20vh)] font-bold leading-[0.9] tracking-tight text-white">
            {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')}
          </p>
          <p className="mt-[1vh] text-[min(2.4vw,3.6vh)] font-medium text-white/70">
            {formatDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
        </div>
        <NextCompetition teamId={teamId} />
        {lastMatch}
        <div className="flex items-center gap-4">
          <div className="shrink-0 rounded-xl bg-white p-2">
            <QRCode value={liveUrl} size={96} label="Open live scoring" />
          </div>
          <p className="text-[min(1.5vw,2.3vh)] leading-snug text-white/60">
            Scan to score a practice match. This screen switches to the match by itself.
          </p>
        </div>
      </div>
      <Scroller>
        {shown.map((c) => (
          <Slot key={c.key} card={c} teamId={teamId} />
        ))}
      </Scroller>
    </div>
  );
}

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/**
 * The card column. Text is scaled up for across-the-room reading, and when the cards are taller than the screen it
 * scrolls down slowly, waits, and starts over.
 */
function Scroller({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1.3);
  useEffect(() => {
    const fit = () => setZoom(Math.max(1, Math.min(2.2, window.innerWidth / 1100)));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  useEffect(() => {
    let raf = 0;
    let y = 0;
    let wait = performance.now() + 8000;
    let last = performance.now();
    const step = (t: number) => {
      const b = box.current;
      const i = inner.current;
      const dt = t - last;
      last = t;
      if (b && i) {
        const over = i.getBoundingClientRect().height - b.clientHeight;
        if (over <= 4) y = 0;
        else if (t >= wait) {
          y += (dt / 1000) * 40;
          if (y >= over) {
            y = over;
            wait = t + 8000 + 1; // pause at the bottom, then jump back to the top
            setTimeout(() => {
              y = 0;
              wait = performance.now() + 8000;
            }, 8000);
          }
        }
        i.style.transform = `translateY(${-y / zoom}px)`;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [zoom]);
  return (
    <div
      ref={box}
      className="relative min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_3%,black_94%,transparent)]"
    >
      {/* Links on the cards go nowhere here: a tap on a touch TV shouldn't leave the board. */}
      <div
        ref={inner}
        className="pointer-events-none columns-1 gap-4 py-[2vh] [@media(min-aspect-ratio:16/10)]:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid [&>*:empty]:hidden"
        style={{ zoom }}
      >
        {children}
      </div>
    </div>
  );
}

/** One card: loaded on its own, and a card that fails is left out instead of taking the board down. */
function Slot({ card, teamId }: { card: BoardCard; teamId: string | null }) {
  const C = card.component;
  return (
    <div data-board-card={card.key}>
      <Skip>
        <Suspense fallback={null}>
          <C teamId={teamId} />
        </Suspense>
      </Skip>
    </div>
  );
}

class Skip extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Rows for this team or the whole program (team_id null), like the tabs themselves show; everything when no team is picked. */
const teamFilter = (teamId: string | null) =>
  teamId ? `team_id.eq.${teamId},team_id.is.null` : 'team_id.is.null,team_id.not.is.null';

function useBoardQuery<T>(name: string, tab: string, teamId: string | null, fn: () => Promise<T>) {
  return useQuery({
    queryKey: ['driver-practice', 'board', name, teamId],
    enabled: enabled(tab),
    refetchInterval: 60_000,
    meta: { persist: false },
    queryFn: fn,
  });
}

/** "12 days to League Meet 3", from the calendar's competitions. */
function NextCompetition({ teamId }: { teamId: string | null }) {
  const sb = useSupabase();
  const q = useBoardQuery('next-comp', 'calendar', teamId, async () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const { data, error } = await sb
      .from('cal_events')
      .select('title, starts_at')
      .eq('kind', 'competition')
      .gte('starts_at', today.toISOString())
      .or(teamFilter(teamId))
      .order('starts_at')
      .limit(1);
    if (error) throw error;
    return (data?.[0] as { title: string; starts_at: string } | undefined) ?? null;
  });
  if (!q.data) return null;
  const start = new Date(q.data.starts_at);
  const day = new Date(start);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000);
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

function List({ items }: { items: { key: string; title: ReactNode; sub?: ReactNode; color?: string }[] }) {
  return (
    <ul className="space-y-1 px-2 pb-3">
      {items.map((i) => (
        <li key={i.key} className="flex items-center gap-3 rounded-md px-2 py-1.5">
          {i.color && <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: i.color }} />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-medium">{i.title}</span>
            {i.sub && <span className="block truncate text-[12px] text-muted">{i.sub}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function PracticeCard({ teamId }: { teamId: string | null }) {
  const sb = useSupabase();
  const q = useBoardQuery('practice', 'driver-practice', teamId, async () => {
    const from = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
    let r = sb.from('drv_runs').select('score, date').gte('date', from).not('score', 'is', null);
    if (teamId) r = r.eq('team_id', teamId);
    const { data, error } = await r;
    if (error) throw error;
    return (data ?? []) as { score: number; date: string }[];
  });
  const runs = q.data ?? [];
  if (!runs.length) return null;
  const scores = runs.map((r) => r.score);
  const best = Math.max(...scores);
  const avg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  return (
    <Card>
      <CardHeader icon={<Timer className="size-4" />} title="This week's practice" />
      <div className="grid grid-cols-3 gap-2 px-4 pb-4 text-center">
        {[
          ['Runs', runs.length],
          ['Best', best],
          ['Average', avg],
        ].map(([l, v]) => (
          <div key={l} className="rounded-md bg-bg-subtle py-2">
            <p className="tabular text-[22px] font-bold">{v}</p>
            <p className="text-[11.5px] uppercase tracking-wide text-muted">{l}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

function TasksCard({ teamId }: { teamId: string | null }) {
  const sb = useSupabase();
  const q = useBoardQuery('tasks', 'tasks', teamId, async () => {
    const soon = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const { data, error } = await sb
      .from('task_items')
      .select('id, title, status, due')
      .neq('status', 'done')
      .or(`status.eq.doing,due.lte.${soon}`)
      .or(teamFilter(teamId))
      .order('due', { ascending: true, nullsFirst: false })
      .limit(8);
    if (error) throw error;
    return (data ?? []) as { id: number; title: string; status: string; due: string | null }[];
  });
  if (!q.data?.length) return null;
  return (
    <Card>
      <CardHeader icon={<ListTodo className="size-4" />} title="Tasks in progress and due soon" />
      <List
        items={q.data.map((t) => ({
          key: String(t.id),
          title: t.title,
          sub: [
            t.status === 'doing' ? 'In progress' : t.status === 'review' ? 'In review' : 'To do',
            t.due && `due ${relativeDay(new Date(`${t.due}T12:00`))}`,
          ]
            .filter(Boolean)
            .join(' · '),
          color:
            t.due && t.due < new Date().toISOString().slice(0, 10)
              ? '#ef4444'
              : t.status === 'doing'
                ? 'var(--accent)'
                : '#a1a1aa',
        }))}
      />
    </Card>
  );
}

function RepairsCard({ teamId }: { teamId: string | null }) {
  const sb = useSupabase();
  const q = useBoardQuery('repairs', 'repairs', teamId, async () => {
    const { data, error } = await sb
      .from('rep_issues')
      .select('id, title, severity, subsystem_text')
      .eq('status', 'open')
      .or(teamFilter(teamId))
      .order('severity', { ascending: false })
      .order('happened_at', { ascending: false })
      .limit(8);
    if (error) throw error;
    return (data ?? []) as { id: string; title: string; severity: number; subsystem_text: string | null }[];
  });
  if (!q.data?.length) return null;
  const sev = ['', 'Minor', 'Major', 'Critical'];
  return (
    <Card>
      <CardHeader icon={<Wrench className="size-4" />} title="Open repairs" />
      <List
        items={q.data.map((r) => ({
          key: r.id,
          title: r.title,
          sub: [sev[r.severity], r.subsystem_text].filter(Boolean).join(' · '),
          color: r.severity >= 3 ? '#ef4444' : r.severity === 2 ? '#f59e0b' : '#a1a1aa',
        }))}
      />
    </Card>
  );
}

function AnnouncementsCard({ teamId }: { teamId: string | null }) {
  const sb = useSupabase();
  const q = useBoardQuery('announcements', 'announcements', teamId, async () => {
    const { data, error } = await sb
      .from('ann_posts')
      .select('id, title, body, created_at')
      .eq('pinned', true)
      .or(teamFilter(teamId))
      .order('created_at', { ascending: false })
      .limit(3);
    if (error) throw error;
    return (data ?? []) as { id: string; title: string; body: string; created_at: string }[];
  });
  if (!q.data?.length) return null;
  return (
    <Card>
      <CardHeader icon={<Megaphone className="size-4" />} title="Pinned" />
      <div className="space-y-3 px-4 pb-4">
        {q.data.map((a) => (
          <div key={a.id}>
            <p className="text-[14px] font-semibold">{a.title}</p>
            {a.body && (
              <p className="line-clamp-3 text-[13px] text-muted">{a.body.replace(/[#*_>`]/g, '')}</p>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
