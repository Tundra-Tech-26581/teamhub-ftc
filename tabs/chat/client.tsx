import { lazy, useSyncExternalStore } from 'react';
import { MessagesSquare, Plus } from 'lucide-react';
import { defineClient, useMe, usePageVisible, useRows } from '@teamhub/sdk';

/** Fired by the Chat tab when a channel is marked as read, so the sidebar badge updates at once. */
export const SEEN_EVENT = 'teamhub-chat-seen';

function readSeen(channelId: string): number {
  try {
    return Number(JSON.parse(localStorage.getItem(`teamhub-seen:chat:${channelId}`) ?? '0')) || 0;
  } catch {
    return 0;
  }
}

/** Number of channels with messages from other people since this device last opened them. */
function useUnreadChannels(): number | undefined {
  const me = useMe();
  const visible = usePageVisible();
  const version = useSyncExternalStore(
    (l) => (window.addEventListener(SEEN_EVENT, l), () => window.removeEventListener(SEEN_EVENT, l)),
    () => Number(sessionStorage.getItem(SEEN_EVENT) ?? 0),
    () => 0,
  );
  const q = useRows<{ channel_id: string; author: string | null; created_at: string }>(
    ['chat', 'latest'],
    (sb) =>
      sb
        .from('chat_messages')
        .select('channel_id, author, created_at')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(300),
    { refetchInterval: visible ? 60_000 : false },
  );
  // Channels set to "Nothing" don't count.
  const mine = useRows<{ channel_id: string; level: string }>(['chat', 'notify', me.id], (sb) =>
    sb.from('chat_notify').select('channel_id, level').eq('user_id', me.id),
  );
  const defaults = useRows<{ id: string; notify_default: string }>(['chat', 'notify-defaults'], (sb) =>
    sb.from('chat_channels').select('id, notify_default'),
  );
  const muted = new Set<string>();
  for (const c of defaults.data ?? []) if (c.notify_default === 'none') muted.add(c.id);
  for (const r of mine.data ?? []) {
    if (r.level === 'none') muted.add(r.channel_id);
    else muted.delete(r.channel_id);
  }
  void version;
  const unread = new Set<string>();
  for (const m of q.data ?? []) {
    if (muted.has(m.channel_id)) continue;
    if (m.author !== me.id && new Date(m.created_at).getTime() > readSeen(m.channel_id))
      unread.add(m.channel_id);
  }
  return unread.size || undefined;
}

// The marker string lets the bundle check prove disabled tabs contribute 0 bytes.
export default defineClient('teamhub-module:chat', {
  icon: MessagesSquare,
  Routes: lazy(() => import('./ui/Routes')),
  useBadge: useUnreadChannels,
  // The voice call you're in, in the corner of every page (Tundra Tech customization, needs the shell slot).
  slots: {
    'core.shell.overlay': lazy(() => import('./ui/ShellOverlay')),
    // Tundra Tech customization: status and who's where (ui/PresenceUi.tsx).
    'core.sidebar.item': lazy(() => import('./ui/PresenceUi').then((m) => ({ default: m.TabPresence }))),
    'core.sidebar.footer': lazy(() => import('./ui/PresenceUi').then((m) => ({ default: m.StatusFooter }))),
  },
  quickActions: [
    {
      id: 'new-channel',
      label: 'New chat channel',
      icon: Plus,
      perm: 'chat.manage_channels',
      href: '/chat?new=1',
      keywords: 'chat channel discussion',
    },
  ],
  notifications: {
    'chat.report': { text: 'reported a chat message' },
    'chat.mention': { text: 'mentioned you in chat' },
    'chat.message': { text: 'posted in a chat channel you follow' },
  },
  entities: {
    message: {
      label: 'Chat message',
      icon: MessagesSquare,
      fetch: async (sb, id) => {
        const { data } = await sb
          .from('chat_messages')
          .select('id, channel_id, body, deleted_at')
          .eq('id', id)
          .maybeSingle();
        if (!data) return null;
        // Show "@Name" for mentions.
        const ids = [...data.body.matchAll(/<@([0-9a-f-]{36})>/g)].map((m: RegExpMatchArray) => m[1]);
        const names = new Map<string, string>();
        if (ids.length) {
          const { data: people } = await sb.from('profiles').select('id, display_name').in('id', ids);
          for (const p of (people ?? []) as { id: string; display_name: string }[])
            names.set(p.id, p.display_name);
        }
        // The formatting code loads only when a message is looked up (it isn't part of every page).
        const { plainChat } = await import('./ui/format');
        const title = data.deleted_at
          ? 'Deleted message'
          : plainChat(data.body, 80, (id) => names.get(id)) || 'Picture';
        return { title, href: `/chat?c=${data.channel_id}&m=${data.id}` };
      },
    },
  },
  search: async (sb, q) => {
    const { data } = await sb
      .from('chat_messages')
      .select('id, channel_id, body, created_at')
      .is('deleted_at', null)
      .ilike('body', `%${q}%`)
      .order('created_at', { ascending: false })
      .limit(5);
    const { plainChat } = await import('./ui/format');
    return (data ?? []).map((m) => ({
      id: m.id,
      title: plainChat(m.body, 80) || 'Picture',
      subtitle: `Chat · ${new Date(m.created_at).toLocaleDateString()}`,
      href: `/chat?c=${m.channel_id}&m=${m.id}`,
    }));
  },
});
