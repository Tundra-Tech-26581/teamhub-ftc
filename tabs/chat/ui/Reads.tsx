/**
 * Read receipts (Tundra Tech customization, CUSTOMIZATIONS.md): how far each person has read a channel, meaning the
 * newest message they've actually had on screen. Small faces show under the last message each person has seen, and
 * "Seen by" in a message's menu lists everyone who has seen it. Everyone who can see the channel can see these.
 */
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, Button, Dialog } from '@teamhub/ui';
import { useMe, usePeople, useRealtime, useRows, useSupabase } from '@teamhub/sdk';
import type { Message } from './data';

export interface Read {
  user_id: string;
  read_at: string;
}

export function useReads(channelId: string) {
  const qc = useQueryClient();
  useRealtime('chat_reads', `channel_id=eq.${channelId}`, () =>
    qc.invalidateQueries({ queryKey: ['chat', 'reads', channelId] }),
  );
  return useRows<Read>(['chat', 'reads', channelId], (sb) =>
    sb.from('chat_reads').select('user_id, read_at').eq('channel_id', channelId),
  );
}

/**
 * Records how far you've read: the newest message that's been on screen, checked as you scroll and as messages
 * arrive, but only while TeamHub is in front of you. Only moves forward.
 */
export function useMarkRead(channelId: string, scroller: RefObject<HTMLDivElement | null>, list: Message[]) {
  const sb = useSupabase();
  const sent = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const check = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (document.visibilityState !== 'visible') return;
        const bottom = el.getBoundingClientRect().bottom;
        let newest = '';
        for (const row of el.querySelectorAll<HTMLElement>('[data-message]')) {
          if (row.getBoundingClientRect().top >= bottom - 8) break;
          const at = row.dataset.createdAt;
          if (at && row.dataset.pending !== 'true' && at > newest) newest = at;
        }
        if (newest && newest > sent.current) {
          sent.current = newest;
          // The request only goes out once something waits for it (Supabase builds it lazily).
          void sb.rpc('chat_set_read', { p_channel: channelId, p_at: newest }).then(({ error }) => {
            if (error) sent.current = ''; // try again next time
          });
        }
      }, 700);
    };
    check();
    el.addEventListener('scroll', check, { passive: true });
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timer.current);
      el.removeEventListener('scroll', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [channelId, list.length, list.at(-1)?.id, sb, scroller]);
}

/** For each message, the people (not you) whose newest read message it is. */
export function useSeenAt(list: Message[], reads: Read[] | undefined) {
  const me = useMe();
  return useMemo(() => {
    const out = new Map<string, string[]>();
    const real = list.filter((m) => !m.pending);
    for (const r of reads ?? []) {
      if (r.user_id === me.id) continue;
      let last: Message | undefined;
      for (const m of real) {
        if (m.created_at <= r.read_at) last = m;
        else break;
      }
      // Nobody's marker sits on their own message: you've obviously seen what you sent.
      if (last) out.set(last.id, [...(out.get(last.id) ?? []), r.user_id]);
    }
    return out;
  }, [list, reads, me.id]);
}

/** The faces under a message: "these people have read up to here". */
export function SeenRow({ userIds, onOpen }: { userIds: string[]; onOpen: () => void }) {
  const people = usePeople();
  const names = userIds.map((id) => people.data?.get(id)?.name ?? 'Someone');
  return (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={onOpen}
        title={`Seen by ${names.join(', ')}`}
        className="mr-2 mt-0.5 flex items-center -space-x-1 rounded-full px-1 py-0.5 hover:bg-bg-subtle"
        data-seen-row
      >
        {userIds.slice(0, 6).map((id, i) => (
          <Avatar
            key={id}
            name={names[i]}
            src={people.data?.get(id)?.avatarUrl}
            size={14}
            className="ring-2 ring-surface"
          />
        ))}
        {userIds.length > 6 && <span className="pl-2 text-[11px] text-muted">+{userIds.length - 6}</span>}
        <span className="sr-only">{`Seen by ${names.join(', ')}`}</span>
      </button>
    </div>
  );
}

/** "Seen by": everyone (not the sender) who has had this message on screen, newest first. */
export function SeenByDialog({
  message,
  reads,
  onClose,
}: {
  message: Message;
  reads: Read[];
  onClose: () => void;
}) {
  const people = usePeople();
  const seen = reads
    .filter((r) => r.user_id !== message.author && r.read_at >= message.created_at)
    .sort((a, b) => b.read_at.localeCompare(a.read_at));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Seen by"
      size="sm"
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {seen.length ? (
        <ul className="space-y-1.5" data-seen-by>
          {seen.map((r) => {
            const p = people.data?.get(r.user_id);
            return (
              <li key={r.user_id} className="flex items-center gap-2.5">
                <Avatar name={p?.name ?? 'Someone'} src={p?.avatarUrl} size={26} />
                <span className="min-w-0 flex-1 truncate text-[13.5px]">{p?.name ?? 'Someone'}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-[13.5px] text-muted">Nobody else has seen it yet.</p>
      )}
      <p className="mt-3 text-[12px] text-faint">
        Everyone who can see this channel sees how far others have read.
      </p>
    </Dialog>
  );
}
