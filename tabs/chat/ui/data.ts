import { useRows } from '@teamhub/sdk';

export interface Channel {
  id: string;
  team_id: string | null;
  name: string;
  description: string;
  post_mode: 'everyone' | 'moderators';
  /** Text channels hold messages; voice channels are calls (LiveKit). */
  kind: 'text' | 'voice';
  /** Who gets notified when someone hasn't chosen for themselves. */
  notify_default: NotifyLevel;
  archived: boolean;
  sort: number;
  created_by: string | null;
  created_at: string;
}

export type NotifyLevel = 'all' | 'mentions' | 'none';

export const NOTIFY_LABEL: Record<NotifyLevel, string> = {
  all: 'All messages',
  mentions: 'Only @mentions',
  none: 'Nothing',
};

/** The signed-in person's own choices, per channel (channels not listed use the channel's default). */
export function useMyNotify(userId: string) {
  return useRows<{ channel_id: string; level: NotifyLevel }>(['chat', 'notify', userId], (sb) =>
    sb.from('chat_notify').select('channel_id, level').eq('user_id', userId),
  );
}

export interface Message {
  id: string;
  channel_id: string;
  team_id: string | null;
  author: string | null;
  body: string;
  reply_to: string | null;
  /** Storage paths in the "chat" bucket (up to 4). */
  images: string[];
  pinned: boolean;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  deleted_by: string | null;
  /** Embedded by useMessages. */
  chat_reactions?: Reaction[];
  /** Shown at once while it is still being sent (only on the sender's screen). */
  pending?: boolean;
}

export interface Reaction {
  emoji: string;
  user_id: string;
  created_at: string;
}

export interface Mute {
  id: string;
  user_id: string;
  team_id: string | null;
  until: string;
  reason: string;
  created_by: string | null;
  created_at: string;
}

export interface Report {
  id: string;
  message_id: string;
  team_id: string | null;
  reported_by: string | null;
  reason: string;
  created_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
  chat_messages: Pick<Message, 'id' | 'channel_id' | 'author' | 'body' | 'deleted_at' | 'created_at'> | null;
}

export interface Filter {
  id: string;
  team_id: string | null;
  pattern: string;
  action: 'block' | 'flag';
  created_by: string | null;
  created_at: string;
}

export interface HistoryRow {
  id: number;
  message_id: string;
  team_id: string | null;
  action: 'edited' | 'deleted';
  body: string;
  images: string[];
  done_by: string | null;
  done_at: string;
  chat_messages: Pick<Message, 'channel_id' | 'author' | 'created_at'> | null;
}

/** How many messages a channel loads at first; "Show older messages" loads this many more each time. */
export const PAGE = 100;

export function useChannels() {
  return useRows<Channel>(['chat', 'channels'], (sb) =>
    sb.from('chat_channels').select('*').order('sort').order('name'),
  );
}

/** The newest messages in a channel, oldest first. */
export function useMessages(channelId: string | null, limit: number) {
  return useRows<Message>(
    ['chat', 'messages', channelId, limit],
    (sb) =>
      sb
        .from('chat_messages')
        .select('*, chat_reactions(emoji, user_id, created_at)')
        .eq('channel_id', channelId)
        .order('created_at', { ascending: false })
        .limit(limit),
    { enabled: !!channelId },
  );
}

/** Latest message time per channel, for unread dots (one small query for all channels). */
export function useLatest() {
  return useRows<Pick<Message, 'channel_id' | 'author' | 'created_at'>>(['chat', 'latest'], (sb) =>
    sb
      .from('chat_messages')
      .select('channel_id, author, created_at')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(300),
  );
}

export function useMyMutes(userId: string) {
  return useRows<Mute>(['chat', 'my-mutes'], (sb) =>
    sb.from('chat_mutes').select('*').eq('user_id', userId).gt('until', new Date().toISOString()),
  );
}

export const channelLabel = (c: Pick<Channel, 'name'>) => `# ${c.name}`;
export const seenKey = (channelId: string) => `chat:${channelId}`;

/** Recent messages across every channel you can read, for the chat overview. */
export type Recent = Pick<
  Message,
  'id' | 'channel_id' | 'team_id' | 'author' | 'body' | 'images' | 'pinned' | 'created_at'
>;
const RECENT_COLS = 'id, channel_id, team_id, author, body, images, pinned, created_at';

export function useRecent() {
  return useRows<Recent>(['chat', 'recent'], (sb) =>
    sb
      .from('chat_messages')
      .select(RECENT_COLS)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(40),
  );
}

/** Messages from the last two weeks that mention you (or @everyone). */
export function useMyMentions(userId: string) {
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  return useRows<Recent>(['chat', 'mentions', userId], (sb) =>
    sb
      .from('chat_messages')
      .select(RECENT_COLS)
      .is('deleted_at', null)
      .neq('author', userId)
      .gte('created_at', since)
      .or(`body.ilike."%<@${userId}>%",body.ilike."%@everyone%"`)
      .order('created_at', { ascending: false })
      .limit(8),
  );
}

export function usePinnedEverywhere() {
  return useRows<Recent>(['chat', 'pinned'], (sb) =>
    sb
      .from('chat_messages')
      .select(RECENT_COLS)
      .is('deleted_at', null)
      .eq('pinned', true)
      .order('created_at', { ascending: false })
      .limit(6),
  );
}

/** When this device last read a channel (milliseconds; 0 = never). Same storage as useLastSeen. */
export function readSeen(channelId: string): number {
  try {
    return Number(JSON.parse(localStorage.getItem(`teamhub-seen:${seenKey(channelId)}`) ?? '0')) || 0;
  } catch {
    return 0;
  }
}

/** Marks channels read on this device (for "Mark all read"). */
export function markSeen(channelIds: string[]) {
  const now = JSON.stringify(Date.now());
  for (const id of channelIds) {
    const key = `teamhub-seen:${seenKey(id)}`;
    try {
      localStorage.setItem(key, now);
    } catch {}
    window.dispatchEvent(new Event(`ls:${key}`));
  }
}

/** Unread count per channel: messages from other people since this device last read it (from useLatest). */
export function unreadCounts(latest: Pick<Message, 'channel_id' | 'author' | 'created_at'>[], meId: string) {
  const counts = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const m of latest) {
    if (m.author === meId) continue;
    if (!seen.has(m.channel_id)) seen.set(m.channel_id, readSeen(m.channel_id));
    if (new Date(m.created_at).getTime() > seen.get(m.channel_id)!)
      counts.set(m.channel_id, (counts.get(m.channel_id) ?? 0) + 1);
  }
  return counts;
}

/** Saved, unsent text per channel on this device. */
export interface Draft {
  text: string;
  /** "#Title" → hub item ref, so shared items survive. */
  items: [string, string][];
}
const draftKey = (channelId: string) => `teamhub-chat-draft:${channelId}`;
export function loadDraft(channelId: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(channelId)) ?? 'null') as Draft | null;
    return d && typeof d.text === 'string'
      ? { text: d.text, items: Array.isArray(d.items) ? d.items : [] }
      : null;
  } catch {
    return null;
  }
}
export function saveDraft(channelId: string, draft: Draft | null) {
  try {
    if (!draft || !draft.text.trim()) localStorage.removeItem(draftKey(channelId));
    else localStorage.setItem(draftKey(channelId), JSON.stringify(draft));
  } catch {}
}
export const hasDraft = (channelId: string) => !!loadDraft(channelId);

/** Who is in each voice call right now (written by the voice server function from LiveKit's reports). */
export interface VoicePresence {
  channel_id: string;
  user_id: string;
  team_id: string | null;
  joined_at: string;
  camera: boolean;
  screen: boolean;
}
export function useVoicePresence() {
  return useRows<VoicePresence>(['chat', 'voice-presence'], (sb) =>
    sb.from('chat_voice_presence').select('*').order('joined_at'),
  );
}

export interface VoiceLogRow {
  id: number;
  channel_id: string;
  user_id: string | null;
  action: 'joined' | 'left' | 'removed' | 'ended';
  detail: string;
  at: string;
}
export function useVoiceLog(channelId: string) {
  return useRows<VoiceLogRow>(['chat', 'voice-log', channelId], (sb) =>
    sb
      .from('chat_voice_log')
      .select('*')
      .eq('channel_id', channelId)
      .order('at', { ascending: false })
      .limit(30),
  );
}
