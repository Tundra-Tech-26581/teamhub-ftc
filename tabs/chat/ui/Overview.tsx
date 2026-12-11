import { useCallback, useMemo, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AtSign,
  CheckCheck,
  Hash,
  Image as ImageIcon,
  Megaphone,
  MessagesSquare,
  Pin,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { Avatar, Button, RelativeTime, Spinner, cn, sameDay } from '@teamhub/ui';
import { useMe, usePeople, useRealtime } from '@teamhub/sdk';
import { SEEN_EVENT } from '../client';
import {
  markSeen,
  unreadCounts,
  useLatest,
  useMyMentions,
  useMyNotify,
  usePinnedEverywhere,
  useRecent,
  type Channel,
  type NotifyLevel,
  type Recent,
} from './data';
import { plainChat } from './format';
import { useLivePresence } from './Voice';

/**
 * Chat home: what's new across every channel you can read. Unread channels, messages that mention you, the latest
 * activity and pinned messages, each one tap away from the conversation.
 */
export function ChatOverview({
  channels,
  onOpen,
}: {
  channels: Channel[];
  onOpen: (channelId: string, messageId?: string) => void;
}) {
  const me = useMe();
  const qc = useQueryClient();
  const people = usePeople();
  const latest = useLatest();
  const recent = useRecent();
  const mentions = useMyMentions(me.id);
  const pinned = usePinnedEverywhere();
  const notify = useMyNotify(me.id);

  // New messages anywhere refresh the overview (a message's channel is checked below, not by the filter).
  useRealtime('chat_messages', null, () => {
    qc.invalidateQueries({ queryKey: ['chat', 'recent'] });
    qc.invalidateQueries({ queryKey: ['chat', 'latest'] });
    qc.invalidateQueries({ queryKey: ['chat', 'mentions'] });
    qc.invalidateQueries({ queryKey: ['chat', 'pinned'] });
  });

  const presence = useLivePresence();
  const calls = channels
    .filter((c) => c.kind === 'voice' && (presence.get(c.id)?.length ?? 0) > 0)
    .map((c) => ({ channel: c, people: presence.get(c.id)! }));
  const byId = useMemo(() => new Map(channels.map((c) => [c.id, c])), [channels]);
  const levelOf = (c: Channel): NotifyLevel =>
    notify.data?.find((r) => r.channel_id === c.id)?.level ?? c.notify_default;
  const nameOf = useCallback((id: string) => people.data?.get(id)?.name ?? null, [people.data]);
  const inView = (m: { channel_id: string }) => byId.has(m.channel_id);
  const newestFirst = (rows: Recent[] | undefined) =>
    [...(rows ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const recentRows = newestFirst(recent.data);
  const mentionsMe = (m: Recent) =>
    m.author !== me.id && (m.body.includes(`<@${me.id}>`) || /(^|[^\w@.])@everyone(?!\w)/.test(m.body));

  const counts = unreadCounts(latest.data ?? [], me.id);
  const unread = channels
    .filter((c) => !c.archived && c.kind !== 'voice' && levelOf(c) !== 'none' && (counts.get(c.id) ?? 0) > 0)
    .map((c) => ({
      channel: c,
      count: counts.get(c.id)!,
      last: recentRows.find((m) => m.channel_id === c.id),
    }))
    .sort((a, b) => b.count - a.count);

  const today = (latest.data ?? []).filter((m) => inView(m) && sameDay(new Date(m.created_at), new Date()));
  const talkers = new Set(today.map((m) => m.author).filter(Boolean)).size;

  const markAll = () => {
    markSeen(channels.map((c) => c.id));
    try {
      sessionStorage.setItem(SEEN_EVENT, String(Date.now()));
    } catch {}
    window.dispatchEvent(new Event(SEEN_EVENT));
  };

  const row = (m: Recent, opts: { showChannel?: boolean } = {}) => {
    const c = byId.get(m.channel_id);
    const name = m.author ? (nameOf(m.author) ?? 'Someone') : 'Someone';
    const preview = plainChat(m.body, 160, nameOf);
    return (
      <li key={m.id}>
        <button
          type="button"
          onClick={() => onOpen(m.channel_id, m.id)}
          className="flex w-full gap-2.5 rounded-md px-2 py-2 text-left hover:bg-bg-subtle"
        >
          <Avatar name={name} src={m.author ? people.data?.get(m.author)?.avatarUrl : null} size={28} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-1.5 text-[12.5px]">
              <span className="truncate font-semibold">{name}</span>
              {opts.showChannel !== false && c && <span className="shrink-0 text-muted">in #{c.name}</span>}
              <RelativeTime date={m.created_at} className="ml-auto shrink-0 text-[11.5px] text-faint" />
            </span>
            <span className="mt-0.5 line-clamp-2 text-[13px] text-muted">
              {preview ||
                (m.images?.length ? (
                  <span className="inline-flex items-center gap-1">
                    <ImageIcon className="size-3.5" aria-hidden />
                    {m.images.length === 1 ? 'Picture' : `${m.images.length} pictures`}
                  </span>
                ) : (
                  '…'
                ))}
            </span>
          </span>
        </button>
      </li>
    );
  };

  const loading = latest.isLoading || recent.isLoading;
  const mine = newestFirst(mentions.data).filter((m) => inView(m) && mentionsMe(m));
  const pins = newestFirst(pinned.data).filter((m) => inView(m) && m.pinned);
  const feed = recentRows.filter(inView).slice(0, 12);

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold">Catch up</h2>
            <p className="text-[13px] text-muted">What's happening across your channels.</p>
          </div>
          {unread.length > 0 && (
            <Button size="sm" icon={<CheckCheck className="size-4" />} onClick={markAll}>
              Mark all read
            </Button>
          )}
        </div>

        <dl className="grid grid-cols-3 gap-2">
          <Stat label="Unread channels" value={unread.length} />
          <Stat label="Messages today" value={today.length >= 300 ? '300+' : today.length} />
          <Stat label="People chatting today" value={talkers} />
        </dl>

        {loading ? (
          <div className="grid place-items-center py-10">
            <Spinner />
          </div>
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {calls.length > 0 && (
              <Section title="In calls now" icon={<Volume2 className="size-4" />} wide>
                <ul className="space-y-0.5">
                  {calls.map(({ channel: c, people: inCall }) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => onOpen(c.id)}
                        className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-bg-subtle"
                      >
                        <Volume2 className="size-4 shrink-0 text-success" aria-hidden />
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{c.name}</span>
                        <span className="flex -space-x-1.5">
                          {inCall.slice(0, 5).map((p) => (
                            <Avatar
                              key={p.user_id}
                              name={nameOf(p.user_id) ?? 'Someone'}
                              src={people.data?.get(p.user_id)?.avatarUrl}
                              size={22}
                            />
                          ))}
                        </span>
                        <span className="text-[12px] text-muted">{inCall.length}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            <Section title="Unread" icon={<MessagesSquare className="size-4" />}>
              {unread.length ? (
                <ul className="space-y-0.5">
                  {unread.map(({ channel: c, count, last }) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => onOpen(c.id)}
                        className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-bg-subtle"
                      >
                        {c.post_mode === 'moderators' ? (
                          <Megaphone className="size-4 shrink-0 text-muted" aria-hidden />
                        ) : (
                          <Hash className="size-4 shrink-0 text-muted" aria-hidden />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-semibold">{c.name}</span>
                          {last && (
                            <span className="block truncate text-[12.5px] text-muted">
                              {last.author ? `${nameOf(last.author) ?? 'Someone'}: ` : ''}
                              {plainChat(last.body, 100, nameOf) || 'Picture'}
                            </span>
                          )}
                        </span>
                        <span className="tabular shrink-0 rounded-full bg-accent px-2 py-0.5 text-[11.5px] font-semibold text-white">
                          {count >= 300 ? '300+' : count}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <Calm icon={<Sparkles className="size-4" />}>You're all caught up.</Calm>
              )}
            </Section>

            <Section title="Mentions of you" icon={<AtSign className="size-4" />}>
              {mine.length ? (
                <ul className="space-y-0.5">{mine.map((m) => row(m))}</ul>
              ) : (
                <Calm>Nobody has mentioned you in the last two weeks.</Calm>
              )}
            </Section>

            <Section title="Latest activity" icon={<MessagesSquare className="size-4" />} wide>
              {feed.length ? (
                <ul className="space-y-0.5">{feed.map((m) => row(m))}</ul>
              ) : (
                <Calm>No messages yet. Pick a channel and say hello!</Calm>
              )}
            </Section>

            {pins.length > 0 && (
              <Section title="Pinned" icon={<Pin className="size-4" />} wide>
                <ul className="space-y-0.5">{pins.map((m) => row(m))}</ul>
              </Section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2.5">
      <dt className="text-[11.5px] text-muted">{label}</dt>
      <dd className="tabular text-[20px] font-semibold leading-tight">{value}</dd>
    </div>
  );
}

function Section({
  title,
  icon,
  wide,
  children,
}: {
  title: string;
  icon: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={cn('rounded-lg border border-border bg-surface p-2', wide && 'lg:col-span-2')}>
      <h3 className="flex items-center gap-1.5 px-2 pb-1 pt-1 text-[12.5px] font-semibold uppercase tracking-wider text-faint">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

function Calm({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 px-2 py-3 text-[13px] text-muted">
      {icon}
      {children}
    </p>
  );
}
