import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { continues, countNew } from './grouping';
import { SeenByDialog, SeenRow, useMarkRead, useReads, useSeenAt } from './Reads';
import { useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  AtSign,
  Bell,
  BellOff,
  BellRing,
  Bold,
  Check,
  Code,
  EyeOff,
  Italic,
  Link as LinkIcon,
  Link2,
  List,
  ListOrdered,
  Smile,
  SquareCode,
  Strikethrough,
  TextQuote,
  Type,
  Underline,
  ArrowLeft,
  ExternalLink,
  Flag,
  Hash,
  Volume2,
  ImagePlus,
  LayoutDashboard,
  ArrowDown,
  Copy,
  Eye,
  Users,
  Megaphone,
  MessagesSquare,
  MicOff,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Reply,
  SendHorizontal,
  Settings2,
  SmilePlus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Menu,
  type MenuItem,
  Segmented,
  Spinner,
  Switch,
  Textarea,
  cn,
  formatDateTime,
  safeHref,
  formatTime,
  processFile,
  type ProcessedFile,
  relativeDay,
  sameDay,
  toast,
  useConfirm,
  useMediaQuery,
} from '@teamhub/ui';
import {
  canWith,
  friendlyError,
  ModuleHeader,
  ModulePurpose,
  PersonName,
  ScopeVisibility,
  Slot,
  TeamBadge,
  TeamScopePicker,
  getRealtime,
  useActivePeople,
  useCan,
  useLastSeen,
  useLocalStorage,
  useMe,
  useNewParam,
  usePeople,
  usePerson,
  useRealtime,
  useSignedUrls,
  useStorageFull,
  storagePath,
  uploadFile,
  useSupabase,
  useTeamScope,
} from '@teamhub/sdk';
import { SEEN_EVENT } from '../client';
import {
  NOTIFY_LABEL,
  useMyNotify,
  type NotifyLevel,
  type Channel,
  type Message,
  PAGE,
  channelLabel,
  seenKey,
  useChannels,
  useLatest,
  useMessages,
  useMyMutes,
  hasDraft,
  loadDraft,
  readSeen,
  saveDraft,
  unreadCounts,
} from './data';
import { ModerationPanel, MuteDialog, ReportDialog } from './Moderation';
import { ChatOverview } from './Overview';
import { MessageSheet, ReactionsWho, SwipeHint, useMessageGestures } from './Touch';
import { useLivePresence, VoiceRoster, VoiceView } from './Voice';

/** The ?c= value for the overview page. */
const HOME = 'home';
import { EmojiPicker, QUICK_REACTIONS } from './Emoji';
import {
  isJumboEmoji,
  itemsToText,
  mentionsToText,
  plainChat,
  renderChat,
  textToItems,
  textToMentions,
} from './format';
import { resolveRef, useHubSearch, useItemChips, type HubResult } from './HubItems';
import { useViewingChannel } from './viewing';
import { POP_IN, RISE_IN, motionOk, useEnter, usePop } from './motion';

/** Lets the sidebar badge know a channel was read on this device. */
function announceSeen() {
  try {
    sessionStorage.setItem(SEEN_EVENT, String(Date.now()));
  } catch {}
  window.dispatchEvent(new Event(SEEN_EVENT));
}

export default function ChatRoutes() {
  const channels = useChannels();
  const scope = useTeamScope();
  const me = useMe();
  const wide = useMediaQuery('(min-width: 900px)');
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('c');
  const focusId = params.get('m');
  const [creating, setCreating] = useNewParam();
  const [editing, setEditing] = useState<Channel | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [moderating, setModerating] = useState(false);
  const canManage = useCan('chat.manage_channels');
  const canModerate = useCan('chat.moderate');
  const canReview = useCan('chat.review');

  const visible = (channels.data ?? []).filter((c) => !scope || !c.team_id || c.team_id === scope);
  const active = visible.filter((c) => !c.archived);
  const archived = visible.filter((c) => c.archived);
  const current = visible.find((c) => c.id === selectedId) ?? null;

  // No channel picked: the overview ("Catch up"). Phones show the channel list first, with the overview one tap away.
  const showHome = !current && (wide || selectedId === HOME);

  function select(id: string | null, messageId?: string) {
    const next = new URLSearchParams(params);
    if (id) next.set('c', id);
    else next.delete('c');
    if (messageId) next.set('m', messageId);
    else next.delete('m');
    setParams(next, { replace: !id || (id === HOME && wide) });
  }

  const list = (
    <ChannelList
      channels={showArchived ? [...active, ...archived] : active}
      selectedId={current ? current.id : showHome ? HOME : null}
      onSelect={(id) => select(id)}
      meId={me.id}
      archivedCount={archived.length}
      showArchived={showArchived}
      onToggleArchived={() => setShowArchived((v) => !v)}
    />
  );

  return (
    <div className="flex h-full flex-col">
      {/* On phones, an open channel gets the whole screen: its own header has the back button. */}
      {(wide || (!current && !showHome)) && (
        <ModuleHeader
          moduleId="chat"
          actions={
            <>
              {(canModerate || canReview) && (
                <Button icon={<ShieldCheck className="size-4" />} onClick={() => setModerating(true)}>
                  Moderation
                </Button>
              )}
              {canManage && (
                <Button
                  variant="primary"
                  icon={<Plus className="size-4" />}
                  onClick={() => setCreating(true)}
                >
                  New channel
                </Button>
              )}
            </>
          }
        />
      )}
      <div className="min-h-0 flex-1">
        {channels.isLoading ? (
          <div className="grid h-full place-items-center">
            <Spinner />
          </div>
        ) : !visible.length ? (
          <EmptyState
            icon={<MessagesSquare />}
            title="No channels yet"
            body={
              <>
                <ModulePurpose moduleId="chat" compact className="mt-2 text-left" />
                {canManage && (
                  <Button
                    className="mt-3"
                    variant="primary"
                    icon={<Plus className="size-4" />}
                    onClick={() => setCreating(true)}
                  >
                    Create the first channel
                  </Button>
                )}
              </>
            }
          />
        ) : wide ? (
          <div className="flex h-full min-h-0">
            <div className="relative w-64 shrink-0 overflow-y-auto border-r border-border">{list}</div>
            <div className="min-w-0 flex-1 bg-surface">
              {current?.kind === 'voice' ? (
                <VoiceView key={current.id} channel={current} onEdit={() => setEditing(current)} />
              ) : current ? (
                <ChannelView
                  key={current.id}
                  channel={current}
                  focusId={focusId}
                  onEdit={() => setEditing(current)}
                />
              ) : (
                <ChatOverview channels={visible} onOpen={(c, m) => select(c, m)} />
              )}
            </div>
          </div>
        ) : current?.kind === 'voice' ? (
          <div className="flex h-full flex-col bg-surface">
            <VoiceView
              key={current.id}
              channel={current}
              onEdit={() => setEditing(current)}
              onBack={() => select(null)}
            />
          </div>
        ) : current ? (
          <div className="flex h-full flex-col bg-surface">
            <ChannelView
              key={current.id}
              channel={current}
              focusId={focusId}
              onEdit={() => setEditing(current)}
              onBack={() => select(null)}
            />
          </div>
        ) : showHome ? (
          <div className="flex h-full flex-col bg-surface">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
              <IconButton label="All channels" size="sm" onClick={() => select(null)}>
                <ArrowLeft className="size-4" />
              </IconButton>
              <h2 className="text-[15px] font-semibold">Overview</h2>
            </div>
            <div className="min-h-0 flex-1">
              <ChatOverview channels={visible} onOpen={(c, m) => select(c, m)} />
            </div>
          </div>
        ) : (
          <div className="relative h-full overflow-y-auto">{list}</div>
        )}
      </div>
      {(creating || editing) && (
        <ChannelDialog
          channel={editing}
          onClose={() => (setCreating(false), setEditing(null))}
          onCreated={(id) => select(id)}
        />
      )}
      {moderating && (
        <ModerationPanel
          onClose={() => setModerating(false)}
          onOpenMessage={(c, m) => (setModerating(false), select(c, m))}
        />
      )}
    </div>
  );
}

function ChannelList({
  channels,
  selectedId,
  onSelect,
  meId,
  archivedCount,
  showArchived,
  onToggleArchived,
}: {
  channels: Channel[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  meId: string;
  archivedCount: number;
  showArchived: boolean;
  onToggleArchived: () => void;
}) {
  const latest = useLatest();
  const mineNotify = useMyNotify(meId);
  const levelOf = (c: Channel): NotifyLevel =>
    mineNotify.data?.find((r) => r.channel_id === c.id)?.level ?? c.notify_default;
  // Re-read per-channel "last seen" times whenever a channel is marked read.
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((x) => x + 1);
    window.addEventListener(SEEN_EVENT, l);
    return () => window.removeEventListener(SEEN_EVENT, l);
  }, []);
  const counts = unreadCounts(latest.data ?? [], meId);
  const presence = useLivePresence();
  const voiceChannels = channels.filter((c) => c.kind === 'voice');
  const textChannels = channels.filter((c) => c.kind !== 'voice');
  const totalUnread = channels.filter(
    (c) => !c.archived && levelOf(c) !== 'none' && c.id !== selectedId && (counts.get(c.id) ?? 0) > 0,
  ).length;
  return (
    <nav aria-label="Channels" className="space-y-0.5 p-2">
      <button
        type="button"
        onClick={() => onSelect(HOME)}
        aria-current={selectedId === HOME ? 'page' : undefined}
        className={cn(
          'mb-1.5 flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13.5px] hover:bg-bg-subtle',
          selectedId === HOME && 'bg-bg-subtle font-medium',
        )}
      >
        <LayoutDashboard className="size-4 shrink-0 text-muted" aria-hidden />
        <span className="min-w-0 flex-1 truncate">Overview</span>
        {totalUnread > 0 && <span className="text-[11.5px] text-muted">{totalUnread} unread</span>}
      </button>
      {textChannels.map((c) => {
        const muted = levelOf(c) === 'none';
        const count = muted || c.id === selectedId ? 0 : (counts.get(c.id) ?? 0);
        const unread = count > 0;
        const draft = c.id !== selectedId && hasDraft(c.id);
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => onSelect(c.id)}
            aria-current={c.id === selectedId ? 'page' : undefined}
            className={cn(
              'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13.5px] hover:bg-bg-subtle',
              c.id === selectedId && 'bg-bg-subtle font-medium',
              (c.archived || muted) && 'text-faint',
            )}
          >
            {c.post_mode === 'moderators' ? (
              <Megaphone className="size-4 shrink-0 text-muted" aria-hidden />
            ) : (
              <Hash className="size-4 shrink-0 text-muted" aria-hidden />
            )}
            <span className={cn('min-w-0 flex-1 truncate', unread && 'font-semibold')}>{c.name}</span>
            {c.archived && <Archive className="size-3.5 shrink-0" aria-label="Archived" />}
            {muted && <BellOff className="size-3.5 shrink-0" aria-label="Notifications off" />}
            {draft && <Pencil className="size-3.5 shrink-0 text-muted" aria-label="Unsent draft" />}
            <TeamBadge teamId={c.team_id} />
            {unread && (
              <span
                className="tabular grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-accent px-1 text-[11px] font-semibold text-white"
                aria-label={`${count} new message${count === 1 ? '' : 's'}`}
              >
                {count > 99 ? '99+' : count}
              </span>
            )}
          </button>
        );
      })}
      {voiceChannels.length > 0 && (
        <p className="px-2.5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-faint">
          Voice
        </p>
      )}
      {voiceChannels.map((c) => {
        const here = presence.get(c.id) ?? [];
        return (
          <div key={c.id}>
            <button
              type="button"
              onClick={() => onSelect(c.id)}
              aria-current={c.id === selectedId ? 'page' : undefined}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13.5px] hover:bg-bg-subtle',
                c.id === selectedId && 'bg-bg-subtle font-medium',
                c.archived && 'text-faint',
              )}
            >
              <Volume2
                className={cn('size-4 shrink-0', here.length ? 'text-success' : 'text-muted')}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              {c.archived && <Archive className="size-3.5 shrink-0" aria-label="Archived" />}
              <TeamBadge teamId={c.team_id} />
              {here.length > 0 && (
                <span className="text-[11.5px] text-muted" aria-label={`${here.length} in the call`}>
                  {here.length}
                </span>
              )}
            </button>
            <VoiceRoster people={here} />
          </div>
        );
      })}
      {archivedCount > 0 && (
        <button
          type="button"
          onClick={onToggleArchived}
          className="mt-2 w-full rounded-md px-2.5 py-1.5 text-left text-[12.5px] text-muted hover:bg-bg-subtle"
        >
          {showArchived ? 'Hide archived channels' : `Show archived channels (${archivedCount})`}
        </button>
      )}
    </nav>
  );
}

/** "Notify me about": All messages / Only @mentions / Nothing, or the channel's default. */
function NotifyMenu({ channel }: { channel: Channel }) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const mine = useMyNotify(me.id);
  const own = mine.data?.find((r) => r.channel_id === channel.id)?.level ?? null;
  const level = own ?? channel.notify_default;
  const set = async (next: NotifyLevel | null) => {
    const { error } =
      next === null
        ? await sb.from('chat_notify').delete().eq('channel_id', channel.id).eq('user_id', me.id)
        : await sb
            .from('chat_notify')
            .upsert(
              { channel_id: channel.id, user_id: me.id, level: next },
              { onConflict: 'channel_id,user_id' },
            );
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['chat', 'notify'] });
  };
  const Icon = level === 'all' ? BellRing : level === 'none' ? BellOff : Bell;
  const pick = (l: NotifyLevel, icon: ReactNode) => ({
    label: `${NOTIFY_LABEL[l]}${l === channel.notify_default ? ' (channel default)' : ''}`,
    icon: own === l || (!own && l === level) ? <Check /> : icon,
    onSelect: () => set(l === channel.notify_default ? null : l),
  });
  return (
    <Menu
      trigger={
        <IconButton label={`Notifications for this channel: ${NOTIFY_LABEL[level]}`} size="sm">
          <Icon className="size-4" />
        </IconButton>
      }
      items={[pick('all', <BellRing />), pick('mentions', <AtSign />), pick('none', <BellOff />)]}
    />
  );
}

function ChannelView({
  channel,
  focusId,
  onEdit,
  onBack,
}: {
  channel: Channel;
  focusId: string | null;
  onEdit: () => void;
  onBack?: () => void;
}) {
  const me = useMe();
  const qc = useQueryClient();
  const [limit, setLimit] = useState(PAGE);
  const messages = useMessages(channel.id, limit);
  const [, markSeen] = useLastSeen(seenKey(channel.id));
  // When you last read this channel, as of opening it: the "New" line goes above the first message after it.
  const seenAtOpen = useRef(readSeen(channel.id));
  const [atBottomNow, setAtBottomNow] = useState(true);
  const [missed, setMissed] = useState(0);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [reporting, setReporting] = useState<Message | null>(null);
  const [muting, setMuting] = useState<string | null>(null);
  const [showPinned, setShowPinned] = useState(false);
  // Tundra Tech customization: read receipts (Reads.tsx).
  const [seenBy, setSeenBy] = useState<Message | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  // True while "Jump to latest" scrolls smoothly, so its in-between positions don't count as scrolling away.
  const jumping = useRef(false);
  const canManage = canWith(me, 'chat.manage_channels', channel.team_id);
  // Phones and tablets: press and hold for actions, swipe to reply (no hover toolbar).
  const touch = useMediaQuery('(hover: none) and (pointer: coarse)');

  const refresh = () => qc.invalidateQueries({ queryKey: ['chat', 'messages', channel.id] });
  useRealtime('chat_reactions', `channel_id=eq.${channel.id}`, () => refresh());
  useRealtime('chat_messages', `channel_id=eq.${channel.id}`, () => {
    refresh();
    qc.invalidateQueries({ queryKey: ['chat', 'latest'] });
  });

  // Messages you just sent show at once (faded) until the server has them.
  const [pending, setPending] = useState<Message[]>([]);
  const list = useMemo(() => {
    const real = messages.data ?? [];
    const ids = new Set(real.map((m) => m.id));
    return [...real, ...pending.filter((p) => !ids.has(p.id))].sort((a, b) =>
      a.created_at.localeCompare(b.created_at),
    );
  }, [messages.data, pending]);
  const lastOwn = useMemo(
    () => [...list].reverse().find((m) => m.author === me.id && !m.deleted_at && !m.pending) ?? null,
    [list, me.id],
  );
  const byId = useMemo(() => new Map(list.map((m) => [m.id, m])), [list]);
  const pinned = list.filter((m) => m.pinned && !m.deleted_at);
  const pictures = useSignedUrls(
    'chat',
    list.flatMap((m) => m.images ?? []),
  );
  const [viewing, setViewing] = useState<string | null>(null);
  const reads = useReads(channel.id);
  useMarkRead(channel.id, scroller, list);
  const seenAt = useSeenAt(list, reads.data);
  const hasMore = (messages.data?.length ?? 0) >= limit;

  // Messages newer than what was there when the channel opened slide in (not the first load or older pages).
  const newestAtOpen = useRef<string | null>(null);
  if (newestAtOpen.current === null && messages.data) newestAtOpen.current = list.at(-1)?.created_at ?? '';

  // Tell the server this channel is on screen (no notifications for it) and mark its notifications read.
  useViewingChannel(channel.id, list.length);

  // Mark read while the channel is open and when leaving it.
  useEffect(() => {
    markSeen();
    announceSeen();
  }, [list.length]);
  useEffect(
    () => () => {
      markSeen();
      announceSeen();
    },
    [],
  );

  // The first message from someone else since you last read the channel (only when it isn't brand new to you).
  const firstNewId = useMemo(() => {
    if (!seenAtOpen.current) return null;
    const first = list.find(
      (m) => m.author !== me.id && !m.pending && new Date(m.created_at).getTime() > seenAtOpen.current,
    );
    return first && first.created_at <= (newestAtOpen.current ?? '') ? first.id : null;
  }, [list, me.id]);

  // Stay at the bottom as new messages arrive, unless someone scrolled up to read older ones.
  const opened = useRef(false);
  // Tundra Tech customization (CUSTOMIZATIONS.md): new messages are found by time, not by counting. A channel with a
  // full page of messages keeps the same count when one arrives (the oldest drops off), which used to stop the
  // scroll and the "new messages" count.
  const newestSeenAt = useRef<string | null>(null);
  // The linked message (from a notification or search) we've already scrolled to. Opening the same link again counts
  // as new (a new navigation).
  const navKey = useLocation().key;
  const focused = useRef<string | null>(null);
  useEffect(() => {
    focused.current = null;
  }, [navKey, focusId]);
  const newest = list.at(-1);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const since = newestSeenAt.current;
    // Counted as the chat shows them: a run of messages from one person (each Enter sends one) counts once.
    const added = countNew(list, since);
    if (newest) newestSeenAt.current = newest.created_at;
    // A linked message: go to it once it's on screen. The list may first come from what this device saved last time
    // (without the new message), so wait for fresh messages, and load older ones if it's further back.
    if (focusId && focused.current !== focusId) {
      const target = el.querySelector<HTMLElement>(`[data-message="${focusId}"]`);
      if (target) {
        focused.current = focusId;
        opened.current = true;
        atBottom.current = false; // Don't let "stay at the latest message" pull away from it.
        target.scrollIntoView({ block: 'center' });
        return;
      }
      if (!messages.data || messages.isFetching) return;
      if (hasMore && limit < PAGE * 10) {
        setLimit((n) => n + PAGE);
        return;
      }
      focused.current = focusId; // Not found (deleted or too old): carry on as usual.
    }
    // First load with unread messages above the fold: start at the "New" line instead of the bottom.
    if (!opened.current && list.length) {
      opened.current = true;
      const line = el.querySelector<HTMLElement>('[data-new-line]');
      if (line && el.scrollHeight - line.offsetTop > el.clientHeight) {
        el.scrollTop = Math.max(0, line.offsetTop - 12);
        atBottom.current = false;
        setAtBottomNow(false);
        return;
      }
    }
    if (atBottom.current) el.scrollTop = el.scrollHeight;
    else if (added > 0) setMissed((n) => n + added);
  }, [list.length, newest?.id, focusId, navKey, messages.isFetching]);

  // Tundra Tech customization (CUSTOMIZATIONS.md): while you're at the latest message, stay there whenever anything
  // changes size, not only when a message is added: pictures finishing loading, a new message's slide-in, a sent
  // message being saved, reactions and edits, and the message box, reply bar or phone keyboard taking room.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const stick = () => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    };
    const ro = new ResizeObserver(stick);
    ro.observe(el);
    if (content.current) ro.observe(content.current);
    return () => ro.disconnect();
  }, []);

  const jumpToLatest = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = true;
    setAtBottomNow(true);
    setMissed(0);
    if (motionOk()) {
      jumping.current = true;
      setTimeout(() => (jumping.current = false), 1500);
    }
    el.scrollTo({ top: el.scrollHeight, behavior: motionOk() ? 'smooth' : 'auto' });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5 sm:px-4">
        {onBack && (
          <IconButton label="All channels" size="sm" onClick={onBack}>
            <ArrowLeft className="size-4" />
          </IconButton>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 truncate text-[15px] font-semibold">
            {channel.post_mode === 'moderators' ? (
              <Megaphone className="size-4 shrink-0" aria-hidden />
            ) : (
              <Hash className="size-4 shrink-0" aria-hidden />
            )}
            {channel.name}
            {channel.archived && <Badge>Archived</Badge>}
          </h2>
          {channel.description && (
            <p className="truncate text-[12.5px] text-muted max-md:hidden">{channel.description}</p>
          )}
          {/* Phones skip the line under the message box, so who can read the channel is said here instead. */}
          <p className="truncate text-[11.5px] text-faint md:hidden">
            <ScopeVisibility teamId={channel.team_id} suffix="(including mentors)" />
          </p>
        </div>
        <NotifyMenu channel={channel} />
        {pinned.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            icon={<Pin className="size-4" />}
            onClick={() => setShowPinned(true)}
          >
            {pinned.length}
          </Button>
        )}
        {canManage && (
          <IconButton label="Channel settings" size="sm" onClick={onEdit}>
            <Settings2 className="size-4" />
          </IconButton>
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          className="relative h-full overflow-y-auto px-2 py-3 sm:px-3"
          // Scrolling yourself stops a "Jump to latest" that's still moving.
          onWheel={() => (jumping.current = false)}
          onTouchStart={() => (jumping.current = false)}
          onScroll={(e) => {
            const el = e.currentTarget;
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            if (jumping.current) {
              if (!near) return;
              jumping.current = false;
            }
            atBottom.current = near;
            if (atBottom.current !== atBottomNow) setAtBottomNow(atBottom.current);
            if (atBottom.current && missed) setMissed(0);
          }}
        >
          <div ref={content}>
            {hasMore && (
              <div className="mb-3 text-center">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => ((atBottom.current = false), setLimit((n) => n + PAGE))}
                >
                  Show older messages
                </Button>
              </div>
            )}
            {messages.isLoading ? (
              <div className="grid place-items-center py-10">
                <Spinner />
              </div>
            ) : !list.length ? (
              <EmptyState
                icon={<Hash />}
                title={`Welcome to ${channelLabel(channel)}`}
                body="No messages yet. Say hello!"
              />
            ) : (
              <ol className="space-y-0.5">
                {list.map((m, i) => {
                  const prev = list[i - 1];
                  const newDay = !prev || !sameDay(new Date(prev.created_at), new Date(m.created_at));
                  const grouped = !newDay && continues(prev, m);
                  return (
                    <MessageItem
                      key={m.id}
                      fresh={newestAtOpen.current !== null && m.created_at > newestAtOpen.current}
                    >
                      {newDay && <DayDivider date={m.created_at} />}
                      {m.id === firstNewId && <NewLine />}
                      <MessageRow
                        message={m}
                        grouped={grouped}
                        replyTarget={m.reply_to ? (byId.get(m.reply_to) ?? null) : null}
                        highlighted={m.id === focusId}
                        onReply={() => setReplyTo(m)}
                        onEdit={() => setEditing(m)}
                        onReport={() => setReporting(m)}
                        onMute={() => m.author && setMuting(m.author)}
                        onChanged={refresh}
                        pictureUrls={pictures.data}
                        onOpenPicture={setViewing}
                        touch={touch}
                        onSeenBy={() => setSeenBy(m)}
                      />
                      {seenAt.has(m.id) && (
                        <SeenRow userIds={seenAt.get(m.id)!} onOpen={() => setSeenBy(m)} />
                      )}
                    </MessageItem>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
        {!atBottomNow && list.length > 0 && <JumpToLatest count={missed} onClick={jumpToLatest} />}
      </div>

      <TypingLine channelId={channel.id} />
      <Composer
        channel={channel}
        replyTo={replyTo}
        editing={editing}
        lastOwn={lastOwn}
        onEditLast={() => lastOwn && (setReplyTo(null), setEditing(lastOwn))}
        onPending={(m) => {
          setPending((p) => [...p, m]);
          setReplyTo(null);
          // Sending takes you to the latest message, even if you'd scrolled up.
          atBottom.current = true;
          setAtBottomNow(true);
          setMissed(0);
        }}
        onPendingDone={async (id, ok) => {
          if (ok) {
            await qc.invalidateQueries({ queryKey: ['chat', 'messages', channel.id] });
            qc.invalidateQueries({ queryKey: ['chat', 'latest'] });
          }
          setPending((p) => p.filter((m) => m.id !== id));
        }}
        onDone={() => {
          setReplyTo(null);
          setEditing(null);
          atBottom.current = true;
          refresh();
        }}
        onCancel={() => (setReplyTo(null), setEditing(null))}
      />

      {seenBy && <SeenByDialog message={seenBy} reads={reads.data ?? []} onClose={() => setSeenBy(null)} />}
      {showPinned && (
        <Dialog
          open
          onOpenChange={(v) => !v && setShowPinned(false)}
          title={`Pinned in ${channelLabel(channel)}`}
        >
          <ul className="space-y-3">
            {pinned.map((m) => (
              <li key={m.id} className="rounded-md border border-border p-3">
                <p className="mb-1 text-[12px] text-muted">
                  <PersonName id={m.author} /> · {formatDateTime(m.created_at)}
                </p>
                <ChatText body={m.body} />
              </li>
            ))}
          </ul>
        </Dialog>
      )}
      {viewing && <PictureViewer url={viewing} onClose={() => setViewing(null)} />}
      {reporting && <ReportDialog message={reporting} onClose={() => setReporting(null)} />}
      {muting && <MuteDialog userId={muting} teamId={channel.team_id} onClose={() => setMuting(null)} />}
    </div>
  );
}

/** Red "New" line above the first message you haven't read. */
function NewLine() {
  return (
    <div
      data-new-line
      role="separator"
      aria-label="New messages"
      className="my-2 flex items-center gap-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-danger"
    >
      <span className="h-px flex-1 bg-danger" />
      New
    </div>
  );
}

/** Floating button shown when you've scrolled up; counts messages that arrived meanwhile (a run from one person once). */
function JumpToLatest({ count, onClick }: { count: number; onClick: () => void }) {
  const ref = useEnter<HTMLButtonElement>(true, RISE_IN, 180);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={cn(
        'absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium shadow-md',
        count ? 'border-accent bg-accent text-white' : 'border-border bg-raised text-fg hover:bg-bg-subtle',
      )}
    >
      <ArrowDown className="size-3.5" aria-hidden />
      {count ? `${count} new message${count === 1 ? '' : 's'}` : 'Jump to latest'}
    </button>
  );
}

function DayDivider({ date }: { date: string }) {
  const d = relativeDay(date);
  const label =
    d === 'today' || d === 'yesterday'
      ? d[0].toUpperCase() + d.slice(1)
      : new Date(date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <div className="my-3 flex items-center gap-3 px-2 text-[11.5px] font-medium text-faint" role="separator">
      <span className="h-px flex-1 bg-border" />
      {label}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

function MessageRow({
  message: m,
  grouped,
  replyTarget,
  highlighted,
  onReply,
  onEdit,
  onReport,
  onMute,
  onChanged,
  pictureUrls,
  onOpenPicture,
  touch,
  onSeenBy,
}: {
  touch: boolean;
  message: Message;
  grouped: boolean;
  replyTarget: Message | null;
  highlighted: boolean;
  onReply: () => void;
  onEdit: () => void;
  onReport: () => void;
  onMute: () => void;
  onChanged: () => void;
  pictureUrls: Map<string, string> | undefined;
  onOpenPicture: (url: string) => void;
  /** Tundra Tech customization: opens "Seen by" for this message. */
  onSeenBy?: () => void;
}) {
  const sb = useSupabase();
  const me = useMe();
  const confirm = useConfirm();
  const author = usePerson(m.author);
  const mine = m.author === me.id;
  const canModerate = canWith(me, 'chat.moderate', m.team_id);
  const canPost = canWith(me, 'chat.post', m.team_id);
  const deleted = !!m.deleted_at;
  const nameOf = useNameOf();
  const [sheet, setSheet] = useState(false);
  const [who, setWho] = useState(false);
  const reactions = m.chat_reactions ?? [];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(mentionsToText(m.body, nameOf));
      toast.success('Copied');
    } catch {
      toast.error("Couldn't copy. Press and hold the text to select it instead.");
    }
  };
  const mentionsMe =
    !deleted && (m.body.includes(`<@${me.id}>`) || /(^|[^\w@.])@everyone(?!\w)/.test(m.body));

  const remove = async () => {
    const ok = await confirm({
      title: 'Delete this message?',
      body: 'It will show as "Message deleted" for everyone. Mentors can still see what it said.',
      danger: true,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    const { error } = await sb.rpc('chat_delete_message', { p_message: m.id });
    if (error) return toast.error(friendlyError(error));
    onChanged();
  };
  const canReact = !deleted && canWith(me, 'chat.post', m.team_id);
  const toggleReaction = async (emoji: string) => {
    const mineAlready = (m.chat_reactions ?? []).some((r) => r.emoji === emoji && r.user_id === me.id);
    const { error } = mineAlready
      ? await sb
          .from('chat_reactions')
          .delete()
          .eq('message_id', m.id)
          .eq('user_id', me.id)
          .eq('emoji', emoji)
      : await sb.from('chat_reactions').insert({ message_id: m.id, user_id: me.id, emoji });
    if (error) return toast.error(friendlyError(error));
    onChanged();
  };
  const pin = async (on: boolean) => {
    const { error } = await sb.rpc('chat_set_pinned', { p_message: m.id, p_pinned: on });
    if (error) return toast.error(friendlyError(error));
    toast.success(on ? 'Pinned' : 'Unpinned');
    onChanged();
  };

  const items: (MenuItem | false | null)[] =
    deleted || m.pending
      ? []
      : [
          canPost && { label: 'Reply', icon: <Reply />, onSelect: onReply },
          mine && canPost && { label: 'Edit', icon: <Pencil />, onSelect: onEdit },
          !!m.body && { label: 'Copy text', icon: <Copy />, onSelect: copy },
          !!onSeenBy && { label: 'Seen by', icon: <Eye />, onSelect: onSeenBy },
          touch &&
            reactions.length > 0 && {
              label: 'See who reacted',
              icon: <Users />,
              onSelect: () => setWho(true),
            },
          canModerate && {
            label: m.pinned ? 'Unpin' : 'Pin to channel',
            icon: m.pinned ? <PinOff /> : <Pin />,
            onSelect: () => pin(!m.pinned),
          },
          !mine && {
            label: 'Report to moderators',
            icon: <Flag />,
            onSelect: onReport,
            separatorBefore: true,
          },
          canModerate &&
            !mine &&
            !!m.author && { label: 'Mute this person…', icon: <MicOff />, onSelect: onMute },
          (mine && canPost) || canModerate
            ? { label: 'Delete', icon: <Trash2 />, onSelect: remove, danger: true, separatorBefore: true }
            : null,
        ];

  const gestures = useMessageGestures({
    enabled: touch && items.some(Boolean),
    onHold: () => setSheet(true),
    onSwipe: canPost && !deleted ? onReply : undefined,
  });

  return (
    <div className="relative">
      <SwipeHint dx={gestures.dx} />
      <div
        data-message={m.id}
        data-created-at={m.created_at}
        data-pending={m.pending ? 'true' : undefined}
        {...gestures.handlers}
        style={gestures.dx ? { transform: `translateX(${gestures.dx}px)` } : undefined}
        className={cn(
          'group relative flex gap-2.5 rounded-md px-2 hover:bg-bg-subtle',
          touch && 'touch-pan-y select-none [-webkit-touch-callout:none]',
          !gestures.dx && 'transition-transform duration-150',
          m.pending && 'opacity-60',
          grouped ? 'py-0.5' : 'mt-2 py-1',
          mentionsMe && 'border-l-2 border-warning bg-warning-soft/40 hover:bg-warning-soft/60',
          highlighted && 'bg-accent/10 ring-1 ring-accent/40',
        )}
      >
        <div className="w-8 shrink-0">
          {!grouped && <Avatar name={author?.name ?? 'Someone'} src={author?.avatarUrl} size={32} />}
        </div>
        <div className="min-w-0 flex-1">
          {replyTarget && (
            <p className="mb-0.5 flex min-w-0 items-center gap-1 text-[12px] text-muted">
              <Reply className="size-3 shrink-0" aria-hidden />
              <span className="shrink-0 font-medium">
                <PersonName id={replyTarget.author} />
              </span>
              <span className="truncate">
                {replyTarget.deleted_at
                  ? 'Message deleted'
                  : plainChat(replyTarget.body, 120, nameOf) || 'Picture'}
              </span>
            </p>
          )}
          {!grouped && (
            <p className="flex items-baseline gap-2">
              <span className="text-[13.5px] font-semibold">{author?.name ?? 'Someone'}</span>
              <time
                className="text-[11.5px] text-faint"
                dateTime={m.created_at}
                title={formatDateTime(m.created_at)}
              >
                {formatTime(m.created_at)}
              </time>
              {m.pending && <span className="text-[11.5px] text-faint">Sending…</span>}
            </p>
          )}
          {grouped && m.pending && <span className="sr-only">Sending…</span>}
          {deleted ? (
            <p className="text-[13px] italic text-faint">Message deleted</p>
          ) : (
            <>
              <div className="flex items-start gap-1.5">
                {m.body ? <ChatText body={m.body} /> : <span className="flex-1" />}
                {m.pinned && <Pin className="mt-1 size-3.5 shrink-0 text-muted" aria-label="Pinned" />}
              </div>
              {(m.images ?? []).length > 0 && (
                <Pictures
                  paths={m.images}
                  urls={m.pending ? new Map(m.images.map((u) => [u, u])) : pictureUrls}
                  from={author?.name ?? 'someone'}
                  onOpen={onOpenPicture}
                />
              )}
            </>
          )}
          {m.edited_at && !deleted && <span className="text-[11px] text-faint">(edited)</span>}
          {!deleted && (
            <Reactions
              message={m}
              canReact={canReact && !m.pending}
              onToggle={toggleReaction}
              touch={touch}
              onWho={() => setWho(true)}
            />
          )}
        </div>
        {items.some(Boolean) && !touch && (
          <div className="absolute -top-3 right-1 flex items-center gap-0.5 rounded-lg border border-border bg-raised p-0.5 opacity-0 shadow-sm focus-within:opacity-100 group-hover:opacity-100 max-md:static max-md:-mr-1 max-md:self-start max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:opacity-100 max-md:shadow-none">
            {canReact &&
              QUICK_REACTIONS.slice(0, 3).map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => toggleReaction(e)}
                  aria-label={`React with ${e}`}
                  className="grid size-8 place-items-center rounded-md text-[16px] leading-none hover:bg-bg-subtle max-md:hidden"
                >
                  {e}
                </button>
              ))}
            {canReact && (
              <EmojiPicker
                label="Pick a reaction"
                onPick={toggleReaction}
                trigger={
                  <IconButton label="Add reaction" size="sm">
                    <SmilePlus className="size-4" />
                  </IconButton>
                }
              />
            )}
            {canPost && (
              <IconButton label="Reply" size="sm" onClick={onReply} className="max-md:hidden">
                <Reply className="size-4" />
              </IconButton>
            )}
            <Menu
              trigger={
                <IconButton label="Message actions" size="sm">
                  <MoreHorizontal className="size-4" />
                </IconButton>
              }
              items={items}
            />
          </div>
        )}
      </div>
      {sheet && (
        <MessageSheet
          open
          onClose={() => setSheet(false)}
          preview={
            <>
              <strong className="font-semibold text-fg">{author?.name ?? 'Someone'}:</strong>{' '}
              {plainChat(m.body, 200, nameOf) || 'Picture'}
            </>
          }
          canReact={canReact}
          onReact={toggleReaction}
          items={items}
        />
      )}
      {who && <ReactionsWho reactions={reactions} onClose={() => setWho(false)} />}
    </div>
  );
}

function Composer({
  channel,
  replyTo,
  editing,
  lastOwn,
  onEditLast,
  onPending,
  onPendingDone,
  onDone,
  onCancel,
}: {
  channel: Channel;
  replyTo: Message | null;
  editing: Message | null;
  /** Your newest message here, for "press Up to edit it". */
  lastOwn: Message | null;
  onEditLast: () => void;
  /** A new message to show right away while it is sent. */
  onPending: (m: Message) => void;
  onPendingDone: (id: string, ok: boolean) => void | Promise<void>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const sb = useSupabase();
  const me = useMe();
  const mutes = useMyMutes(me.id);
  // Unsent text is kept per channel on this device, so switching channels doesn't lose it.
  const [draft] = useState(() => loadDraft(channel.id));
  const [text, setText] = useState(draft?.text ?? '');
  const [busy, setBusy] = useState(false);
  const [attached, setAttached] = useState<{ file: ProcessedFile; preview: string }[]>([]);
  const [processing, setProcessing] = useState(false);
  const storageFull = useStorageFull();
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [showFormat, setShowFormat] = useLocalStorage('teamhub-chat-format-bar', false);

  // Grow the message box with its text, up to about 8 lines.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, 200)}px`;
  }, [text]);

  /** Replaces the selection (or inserts at the cursor) and selects `select` within the new text. */
  const edit = (
    make: (value: string, a: number, b: number) => { value: string; selStart: number; selEnd: number },
  ) => {
    const el = box.current;
    if (!el) return;
    const next = make(el.value, el.selectionStart, el.selectionEnd);
    setText(next.value);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.selStart, next.selEnd);
    });
  };
  const wrap = (before: string, after = before, placeholder = 'text') =>
    edit((v, a, b) => {
      const sel = v.slice(a, b) || placeholder;
      return {
        value: v.slice(0, a) + before + sel + after + v.slice(b),
        selStart: a + before.length,
        selEnd: a + before.length + sel.length,
      };
    });
  const prefixLines = (make: (i: number) => string) =>
    edit((v, a, b) => {
      const start = v.lastIndexOf('\n', a - 1) + 1;
      const end = v.indexOf('\n', b);
      const stop = end === -1 ? v.length : end;
      const block = v
        .slice(start, stop)
        .split('\n')
        .map((l, i) => make(i) + l)
        .join('\n');
      return {
        value: v.slice(0, start) + block + v.slice(stop),
        selStart: start,
        selEnd: start + block.length,
      };
    });
  const insert = (t: string) =>
    edit((v, a, b) => ({
      value: v.slice(0, a) + t + v.slice(b),
      selStart: a + t.length,
      selEnd: a + t.length,
    }));
  const link = () =>
    edit((v, a, b) => {
      const label = v.slice(a, b) || 'link text';
      const before = `${v.slice(0, a)}[${label}](`;
      return {
        value: `${before}https://)${v.slice(b)}`,
        selStart: before.length,
        selEnd: before.length + 'https://'.length,
      };
    });
  const FORMATS = [
    { label: 'Bold', keys: 'Ctrl+B', icon: Bold, run: () => wrap('**') },
    { label: 'Italic', keys: 'Ctrl+I', icon: Italic, run: () => wrap('*') },
    { label: 'Underline', keys: 'Ctrl+U', icon: Underline, run: () => wrap('__') },
    { label: 'Strikethrough', keys: 'Ctrl+Shift+X', icon: Strikethrough, run: () => wrap('~~') },
    { label: 'Code', keys: 'Ctrl+E', icon: Code, run: () => wrap('`', '`', 'code') },
    { label: 'Code block', keys: '', icon: SquareCode, run: () => wrap('```\n', '\n```', 'code') },
    { label: 'Quote', keys: '', icon: TextQuote, run: () => prefixLines(() => '> ') },
    { label: 'Bulleted list', keys: '', icon: List, run: () => prefixLines(() => '- ') },
    { label: 'Numbered list', keys: '', icon: ListOrdered, run: () => prefixLines((i) => `${i + 1}. `) },
    { label: 'Link', keys: '', icon: LinkIcon, run: link },
    { label: 'Spoiler (hidden until tapped)', keys: '', icon: EyeOff, run: () => wrap('||') },
  ];
  const canPost = canWith(me, 'chat.post', channel.team_id);
  const canModerate = canWith(me, 'chat.moderate', channel.team_id);
  const mute = (mutes.data ?? []).find(
    (x) => !x.team_id || !channel.team_id || x.team_id === channel.team_id,
  );
  const nameOf = useNameOf();
  const readers = useActivePeople(channel.team_id);
  const [mention, setMention] = useState<{ start: number; query: string; index: number } | null>(null);
  const suggestions = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    const list: { id: string; name: string; hint?: string; avatarUrl?: string | null }[] = readers
      .filter(
        (p) =>
          p.id !== me.id &&
          p.name
            .toLowerCase()
            .split(/\s+/)
            .concat(p.name.toLowerCase())
            .some((w) => w.startsWith(q)),
      )
      .slice(0, 6)
      .map((p) => ({ id: p.id, name: p.name, avatarUrl: p.avatarUrl }));
    if (canModerate && 'everyone'.startsWith(q))
      list.push({ id: 'everyone', name: 'everyone', hint: 'Tell everyone who can see this channel' });
    return list;
  }, [mention, readers, me.id, canModerate]);
  const findMention = (value: string, caret: number) => {
    const m = /(^|[\s(])@([\p{L}\p{N}_.'-]*(?: [\p{L}\p{N}_.'-]*)?)$/u.exec(value.slice(0, caret));
    setMention(m ? { start: caret - m[2].length - 1, query: m[2], index: 0 } : null);
  };
  const chooseMention = (name: string) => {
    if (!mention) return;
    const el = box.current;
    const caret = el?.selectionStart ?? text.length;
    const insertText = `@${name} `;
    const next = text.slice(0, mention.start) + insertText + text.slice(caret);
    setText(next);
    setMention(null);
    const pos = mention.start + insertText.length;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  // Sharing hub items: "#" opens a search over every tab, like @ does for people.
  const qc = useQueryClient();
  const picked = useRef(new Map<string, string>(draft?.items ?? [])).current;
  const [itemQ, setItemQ] = useState<{ start: number; query: string; index: number } | null>(null);
  const hub = useHubSearch(itemQ ? itemQ.query : null);
  const findItem = (value: string, caret: number) => {
    const m = /(^|[\s(])#([^\s#][^#\n]{0,40}|)$/.exec(value.slice(0, caret));
    setItemQ(m ? { start: caret - m[2].length - 1, query: m[2], index: 0 } : null);
  };
  const chooseItem = async (r: HubResult) => {
    if (!itemQ) return;
    const start = itemQ.start;
    const el = box.current;
    const caret = el?.selectionStart ?? text.length;
    setItemQ(null);
    const ref = await resolveRef(sb, r);
    if (!ref) return toast.error("That item can't be shared from here. Paste its link instead.");
    const title =
      r.title
        .replace(/[\n#<>]/g, ' ')
        .trim()
        .slice(0, 60) || 'item';
    picked.set(title, ref);
    const insertText = `#${title} `;
    setText((t) => t.slice(0, start) + insertText + t.slice(caret));
    const pos = start + insertText.length;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };
  const startItemSearch = () => {
    const el = box.current;
    if (!el) return;
    const a = el.selectionStart;
    const needsSpace = a > 0 && !/\s/.test(el.value[a - 1]);
    insert(needsSpace ? ' #' : '#');
    setItemQ({ start: a + (needsSpace ? 1 : 0), query: '', index: 0 });
  };

  // "Typing…": tell the channel at most every 3 seconds while typing; stop when sent, cleared or leaving.
  const lastPing = useRef(0);
  const stopTyping = () => {
    if (!lastPing.current) return;
    lastPing.current = 0;
    sb.from('chat_typing')
      .delete()
      .eq('channel_id', channel.id)
      .eq('user_id', me.id)
      .then(() => undefined);
  };
  const pingTyping = (value: string) => {
    if (!value.trim()) return stopTyping();
    if (Date.now() - lastPing.current < 3000) return;
    lastPing.current = Date.now();
    sb.from('chat_typing')
      .upsert({ channel_id: channel.id, user_id: me.id }, { onConflict: 'channel_id,user_id' })
      .then(() => undefined);
  };
  useEffect(() => stopTyping, [channel.id]);

  // Save the draft as you type (not while editing a sent message).
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const textRef = useRef(text);
  textRef.current = text;
  useEffect(() => {
    if (editing) return;
    const t = window.setTimeout(() => saveDraft(channel.id, { text, items: [...picked] }), 300);
    return () => window.clearTimeout(t);
  }, [text, editing, channel.id]);
  useEffect(
    () => () => {
      if (!editingRef.current) saveDraft(channel.id, { text: textRef.current, items: [...picked] });
    },
    [channel.id],
  );
  // Editing an old message borrows the box; your unsent text comes back afterwards.
  const stash = useRef<string | null>(null);
  useEffect(() => {
    if (editing && stash.current === null) stash.current = text;
    if (!editing && stash.current !== null) {
      setText(stash.current);
      stash.current = null;
    }
  }, [editing]);

  useEffect(() => {
    if (editing)
      setText(
        itemsToText(
          mentionsToText(editing.body, nameOf),
          (ref) => qc.getQueryData<{ title?: string } | null>(['entity', ref])?.title,
          picked,
        ),
      );
    if (editing || replyTo) box.current?.focus();
  }, [editing, replyTo]);

  if (channel.archived)
    return <Notice>This channel is archived. You can read it, but nobody can send new messages.</Notice>;
  if (!canPost) return <Notice>You can read this channel, but you can't send messages.</Notice>;
  if (channel.post_mode === 'moderators' && !canModerate)
    return <Notice>Only moderators post in this channel.</Notice>;
  if (mute)
    return (
      <Notice>
        You're muted until {formatDateTime(mute.until)}
        {mute.reason ? `: ${mute.reason}` : ''}. You can still read messages.
      </Notice>
    );

  const attach = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (!images.length || editing) return;
    if (storageFull)
      return toast.error(
        'File storage is almost full, so pictures are paused. An admin can free space in Admin > Storage.',
      );
    const room = MAX_PICTURES - attached.length;
    if (room <= 0) return toast.error(`Up to ${MAX_PICTURES} pictures per message`);
    if (images.length > room)
      toast.info(
        `Only the first ${room} picture${room === 1 ? '' : 's'} were added (${MAX_PICTURES} per message)`,
      );
    setProcessing(true);
    try {
      const done = await Promise.all(images.slice(0, room).map((f) => processFile(f, 'photo')));
      setAttached((a) => [...a, ...done.map((file) => ({ file, preview: URL.createObjectURL(file.blob) }))]);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setProcessing(false);
    }
  };
  const unattach = (i: number) =>
    setAttached((a) => {
      URL.revokeObjectURL(a[i].preview);
      return a.filter((_, j) => j !== i);
    });

  const send = async () => {
    const body = textToItems(textToMentions(text.trim(), readers), picked);
    const files = editing ? [] : attached;
    if ((!body && !files.length) || busy || processing) return;
    if (editing) {
      setBusy(true);
      try {
        const res = await sb.from('chat_messages').update({ body }).eq('id', editing.id);
        if (res.error) throw res.error;
        setText('');
        onDone();
      } catch (e) {
        toast.error(friendlyError(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    // New message: show it at once, clear the box, and send in the background.
    const id = crypto.randomUUID();
    const before = { text, items: [...picked] };
    const reply = replyTo?.id ?? null;
    onPending({
      id,
      channel_id: channel.id,
      team_id: channel.team_id,
      author: me.id,
      body,
      reply_to: reply,
      images: files.map((f) => f.preview),
      pinned: false,
      created_at: new Date().toISOString(),
      edited_at: null,
      deleted_at: null,
      deleted_by: null,
      chat_reactions: [],
      pending: true,
    });
    setText('');
    setAttached([]);
    picked.clear();
    saveDraft(channel.id, null);
    stopTyping();
    try {
      const images = await Promise.all(
        files.map((f) => uploadFile('chat', storagePath(channel.team_id, id, f.file.name), f.file)),
      );
      const res = await sb
        .from('chat_messages')
        .insert({ id, channel_id: channel.id, author: me.id, body, images, reply_to: reply });
      if (res.error) throw res.error;
      await onPendingDone(id, true);
      files.forEach((f) => URL.revokeObjectURL(f.preview));
    } catch (e) {
      await onPendingDone(id, false);
      // Put it back in the box (unless you've started typing something else) so nothing is lost.
      setText((t) => t || before.text);
      before.items.forEach(([k, v]) => picked.set(k, v));
      setAttached((a) => (a.length ? a : files));
      toast.error(friendlyError(e));
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (itemQ) {
      const n = hub.results.length;
      if (n && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        setItemQ({ ...itemQ, index: (itemQ.index + (e.key === 'ArrowDown' ? 1 : -1) + n) % n });
        return;
      }
      if (n && (e.key === 'Enter' || e.key === 'Tab')) {
        e.preventDefault();
        chooseItem(hub.results[Math.min(itemQ.index, n - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setItemQ(null);
        return;
      }
    }
    if (mention && suggestions.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setMention({ ...mention, index: (mention.index + step + suggestions.length) % suggestions.length });
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        chooseMention(suggestions[Math.min(mention.index, suggestions.length - 1)].name);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      const shortcut = !e.shiftKey ? { b: 0, i: 1, u: 2, e: 4 }[k] : k === 'x' ? 3 : undefined;
      if (shortcut !== undefined) {
        e.preventDefault();
        FORMATS[shortcut].run();
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
    // Up in an empty box edits your last message, like Discord.
    if (e.key === 'ArrowUp' && !text && !editing && !attached.length && lastOwn && !e.shiftKey) {
      e.preventDefault();
      onEditLast();
    }
    if (e.key === 'Escape' && (editing || replyTo)) {
      setText('');
      onCancel();
    }
  };

  return (
    <div className="border-t border-border px-3 pb-3 pt-2 sm:px-4">
      {(replyTo || editing) && (
        <div className="mb-1.5 flex items-center gap-2 text-[12.5px] text-muted">
          {editing ? <Pencil className="size-3.5" aria-hidden /> : <Reply className="size-3.5" aria-hidden />}
          <span className="min-w-0 flex-1 truncate">
            {editing ? (
              'Editing your message'
            ) : (
              <>
                Replying to <PersonName id={replyTo!.author} />:{' '}
                {plainChat(replyTo!.body, 120, nameOf) || 'a picture'}
              </>
            )}
          </span>
          <IconButton label="Cancel" size="sm" onClick={() => (setText(''), onCancel())}>
            <X className="size-4" />
          </IconButton>
        </div>
      )}
      {attached.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-2" aria-label="Pictures to send">
          {attached.map((a, i) => (
            <li key={a.preview} className="relative">
              <img
                src={a.preview}
                alt={a.file.originalName}
                className="size-16 rounded-md border border-border object-cover"
              />
              <button
                type="button"
                onClick={() => unattach(i)}
                aria-label={`Remove ${a.file.originalName}`}
                className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-raised text-muted shadow ring-1 ring-border hover:text-fg"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {itemQ && (
        <div className="mb-1.5 overflow-hidden rounded-lg border border-border bg-raised py-1 shadow-md">
          {itemQ.query.trim().length < 2 ? (
            <p className="px-3 py-1.5 text-[12.5px] text-muted">
              Type to search the hub: parts, events, checklists, tasks, photos… Picking one shares a link
              everyone here can open (if they're allowed to see it).
            </p>
          ) : hub.loading && !hub.results.length ? (
            <p className="px-3 py-1.5 text-[12.5px] text-muted">Searching…</p>
          ) : !hub.results.length ? (
            <p className="px-3 py-1.5 text-[12.5px] text-muted">Nothing found for “{itemQ.query}”.</p>
          ) : (
            <ul id="chat-item-list" role="listbox" aria-label="Hub items to share">
              {hub.results.map((r, i) => (
                <li
                  key={r.key}
                  id={`chat-item-${i}`}
                  role="option"
                  aria-selected={i === itemQ.index}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    chooseItem(r);
                  }}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13.5px]',
                    i === itemQ.index && 'bg-bg-subtle',
                  )}
                >
                  <r.icon className="size-4 shrink-0 text-muted" />
                  <span className="min-w-0 truncate font-medium">{r.title}</span>
                  {r.subtitle && (
                    <span className="min-w-0 truncate text-[12px] text-muted">{r.subtitle}</span>
                  )}
                  <span className="ml-auto shrink-0 text-[11.5px] text-faint">{r.moduleName}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {mention && suggestions.length > 0 && (
        <ul
          id="chat-mention-list"
          role="listbox"
          aria-label="People to mention"
          className="mb-1.5 overflow-hidden rounded-lg border border-border bg-raised py-1 shadow-md"
        >
          {suggestions.map((p, i) => (
            <li
              key={p.id}
              id={`chat-mention-${i}`}
              role="option"
              aria-selected={i === mention.index}
              onMouseDown={(e) => {
                e.preventDefault();
                chooseMention(p.name);
              }}
              className={cn(
                'flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13.5px]',
                i === mention.index && 'bg-bg-subtle',
              )}
            >
              {p.id === 'everyone' ? (
                <span className="grid size-6 place-items-center rounded-full bg-warning-soft">
                  <Megaphone className="size-3.5" aria-hidden />
                </span>
              ) : (
                <Avatar name={p.name} src={p.avatarUrl} size={24} />
              )}
              <span className="font-medium">{p.id === 'everyone' ? '@everyone' : p.name}</span>
              {p.hint && <span className="truncate text-[12px] text-muted">{p.hint}</span>}
            </li>
          ))}
        </ul>
      )}
      {showFormat && (
        <div role="toolbar" aria-label="Formatting" className="mb-1.5 flex flex-wrap items-center gap-0.5">
          {FORMATS.map((f) => (
            <IconButton
              key={f.label}
              label={f.keys ? `${f.label} (${f.keys})` : f.label}
              size="sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={f.run}
            >
              <f.icon className="size-4" />
            </IconButton>
          ))}
        </div>
      )}
      <form
        className="flex items-end gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        onDragOver={(e) => !editing && e.dataTransfer.types.includes('Files') && e.preventDefault()}
        onDrop={(e) => {
          if (editing || !e.dataTransfer.files.length) return;
          e.preventDefault();
          attach([...e.dataTransfer.files]);
        }}
      >
        {!editing && (
          <>
            <input
              ref={picker}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                attach([...(e.target.files ?? [])]);
                e.target.value = '';
              }}
            />
            <IconButton
              label={storageFull ? 'Pictures are paused: file storage is almost full' : 'Add pictures'}
              onClick={() => picker.current?.click()}
              disabled={storageFull || attached.length >= MAX_PICTURES}
              loading={processing}
            >
              <ImagePlus className="size-4" />
            </IconButton>
          </>
        )}
        {!editing && (
          <IconButton label="Share a hub item (#)" onClick={startItemSearch}>
            <Link2 className="size-4" />
          </IconButton>
        )}
        <IconButton
          label={showFormat ? 'Hide formatting' : 'Show formatting'}
          aria-pressed={showFormat}
          onClick={() => setShowFormat(!showFormat)}
          className={showFormat ? 'bg-bg-subtle text-fg' : undefined}
        >
          <Type className="size-4" />
        </IconButton>
        <EmojiPicker
          label="Add an emoji"
          onPick={insert}
          trigger={
            <IconButton label="Add an emoji" className="max-sm:hidden">
              <Smile className="size-4" />
            </IconButton>
          }
        />
        <Textarea
          ref={box}
          rows={1}
          maxLength={4000}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            findMention(e.target.value, e.target.selectionStart);
            findItem(e.target.value, e.target.selectionStart);
            if (!editing) pingTyping(e.target.value);
          }}
          onKeyDown={onKey}
          onClick={(e) => {
            findMention(e.currentTarget.value, e.currentTarget.selectionStart);
            findItem(e.currentTarget.value, e.currentTarget.selectionStart);
          }}
          onBlur={() =>
            setTimeout(() => {
              setMention(null);
              setItemQ(null);
            }, 150)
          }
          aria-autocomplete="list"
          aria-controls={
            itemQ && hub.results.length
              ? 'chat-item-list'
              : suggestions.length
                ? 'chat-mention-list'
                : undefined
          }
          aria-activedescendant={
            itemQ && hub.results.length
              ? `chat-item-${itemQ.index}`
              : suggestions.length && mention
                ? `chat-mention-${mention.index}`
                : undefined
          }
          onPaste={(e) => {
            const files = [...e.clipboardData.files];
            if (files.some((f) => f.type.startsWith('image/'))) {
              e.preventDefault();
              attach(files);
            }
          }}
          placeholder={`Message ${channelLabel(channel)}`}
          aria-label={`Message ${channelLabel(channel)}`}
          className="max-h-[200px] min-h-9 flex-1 resize-none"
        />
        <IconButton
          label={editing ? 'Save' : 'Send'}
          variant="primary"
          type="submit"
          loading={busy}
          disabled={!text.trim() && (!!editing || !attached.length)}
        >
          <SendHorizontal className="size-4" />
        </IconButton>
      </form>
      <p className="mt-1 text-[11.5px] text-faint max-md:hidden">
        <ScopeVisibility
          teamId={channel.team_id}
          suffix="(including mentors). Enter sends, Shift+Enter adds a line. Paste or drop screenshots to add them."
        />
      </p>
    </div>
  );
}

/** Display name for a person id, from the cached people list. */
function useNameOf() {
  const people = usePeople();
  return useCallback((id: string) => people.data?.get(id)?.name ?? null, [people.data]);
}

/** Who else is typing in this channel right now (rows touched in the last 6 seconds). */
function TypingLine({ channelId }: { channelId: string }) {
  const sb = useSupabase();
  const me = useMe();
  const nameOf = useNameOf();
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [, tick] = useState(0);
  useEffect(() => {
    setTyping({});
    let ch: { unsubscribe: () => unknown } | null = null;
    let cancelled = false;
    getRealtime(sb).then((rt) => {
      if (cancelled) return;
      ch = rt
        .channel(`chat-typing:${channelId}:${Math.random().toString(36).slice(2, 7)}`)
        .on(
          'postgres_changes' as never,
          { event: '*', schema: 'public', table: 'chat_typing', filter: `channel_id=eq.${channelId}` },
          (p: { eventType: string; new?: { user_id?: string }; old?: { user_id?: string } }) => {
            const user = p.new?.user_id ?? p.old?.user_id;
            if (!user || user === me.id) return;
            setTyping((t) => {
              const next = { ...t };
              if (p.eventType === 'DELETE') delete next[user];
              else next[user] = Date.now();
              return next;
            });
          },
        )
        // A new message from someone means they've stopped typing (delete events can't be filtered by channel).
        .on(
          'postgres_changes' as never,
          { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `channel_id=eq.${channelId}` },
          (p: { new?: { author?: string } }) => {
            const author = p.new?.author;
            if (author)
              setTyping((t) => {
                if (!(author in t)) return t;
                const next = { ...t };
                delete next[author];
                return next;
              });
          },
        )
        .subscribe();
    });
    const timer = setInterval(() => tick((x) => x + 1), 2000);
    return () => {
      cancelled = true;
      ch?.unsubscribe();
      clearInterval(timer);
    };
  }, [sb, channelId, me.id]);
  const now = Date.now();
  const names = Object.entries(typing)
    .filter(([, at]) => now - at < 6000)
    .map(([id]) => nameOf(id) ?? 'Someone');
  const text =
    names.length === 0
      ? ''
      : names.length === 1
        ? `${names[0]} is typing…`
        : names.length === 2
          ? `${names[0]} and ${names[1]} are typing…`
          : 'Several people are typing…';
  return (
    <p
      aria-live="polite"
      className={cn(
        'flex items-center gap-1.5 truncate px-4 text-[12px] text-muted',
        text ? 'h-5' : 'h-0 md:h-5',
      )}
    >
      {text && <TypingDots key="dots" />}
      {text && <TypingText text={text} />}
    </p>
  );
}

function TypingText({ text }: { text: string }) {
  const ref = useEnter<HTMLSpanElement>(true, [{ opacity: 0 }, { opacity: 1 }], 180);
  return (
    <span ref={ref} className="truncate">
      {text}
    </span>
  );
}

/** Three dots that bounce in turn, like Discord and Google Chat. Still (just dots) for "reduce motion". */
function TypingDots() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!motionOk()) return;
    const anims = [...(ref.current?.children ?? [])].map((dot, i) =>
      (dot as HTMLElement).animate?.(
        [
          { transform: 'translateY(0)', opacity: 0.4 },
          { transform: 'translateY(-3px)', opacity: 1, offset: 0.3 },
          { transform: 'translateY(0)', opacity: 0.4, offset: 0.6 },
          { transform: 'translateY(0)', opacity: 0.4 },
        ],
        { duration: 1100, delay: i * 160, iterations: Infinity, easing: 'ease-in-out' },
      ),
    );
    return () => anims.forEach((a) => a?.cancel());
  }, []);
  return (
    <span ref={ref} aria-hidden className="inline-flex shrink-0 items-center gap-[3px]">
      <span className="size-[5px] rounded-full bg-current" />
      <span className="size-[5px] rounded-full bg-current" />
      <span className="size-[5px] rounded-full bg-current" />
    </span>
  );
}

/** One message in the list; new ones (sent while you're watching) rise in. */
function MessageItem({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  const ref = useEnter<HTMLLIElement>(fresh, RISE_IN, 220);
  return <li ref={ref}>{children}</li>;
}

function ChatText({ body }: { body: string }) {
  const me = useMe();
  const nameOf = useNameOf();
  const html = useMemo(() => renderChat(body, { nameOf, me: me.id }), [body, nameOf, me.id]);
  const jumbo = useMemo(() => isJumboEmoji(body), [body]);
  const { container, chips } = useItemChips(html);
  const reveal = (target: EventTarget) => {
    const el = (target as HTMLElement).closest?.('[data-spoiler]');
    if (el) el.toggleAttribute('data-shown');
    return !!el;
  };
  return (
    <>
      <div
        ref={container}
        className={cn(
          'th-prose relative min-w-0 flex-1 break-words leading-relaxed [&_pre]:relative [&_pre]:my-1 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-bg-subtle [&_pre]:p-2.5 [&_pre]:text-[12.5px] [&_pre]:leading-snug [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_s]:text-muted',
          jumbo ? 'text-[2rem] leading-tight' : 'text-[14px]',
        )}
        onClick={(e) => reveal(e.target)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && reveal(e.target)) e.preventDefault();
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {chips}
    </>
  );
}

/** A reaction button that pops in when first added and bounces when its count changes. */
function ReactionChip({
  fresh,
  count,
  touch,
  onHold,
  ...props
}: {
  fresh: boolean;
  count: number;
  touch: boolean;
  onHold: () => void;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  // Press and hold a reaction on a phone to see who reacted (instead of opening the message's actions).
  const hold = useMessageGestures({ enabled: touch, onHold });
  const h = hold.handlers as Partial<Record<string, (e: never) => void>>;
  const stop = (k: string) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    h[k]?.(e as never);
  };
  const touchProps = touch
    ? {
        onTouchStart: stop('onTouchStart'),
        onTouchMove: stop('onTouchMove'),
        onTouchEnd: stop('onTouchEnd'),
        onTouchCancel: stop('onTouchCancel'),
        onContextMenu: stop('onContextMenu'),
        onClickCapture: h.onClickCapture,
      }
    : {};
  const enter = useEnter<HTMLButtonElement>(fresh, POP_IN, 300);
  const pop = usePop<HTMLButtonElement>(count);
  const setRef = useCallback(
    (el: HTMLButtonElement | null) => {
      enter.current = el;
      pop.current = el;
    },
    [enter, pop],
  );
  return <button ref={setRef} type="button" {...props} {...touchProps} />;
}

function Reactions({
  message,
  canReact,
  onToggle,
  touch,
  onWho,
}: {
  message: Message;
  canReact: boolean;
  onToggle: (emoji: string) => void;
  touch: boolean;
  onWho: () => void;
}) {
  const me = useMe();
  const people = usePeople();
  const list = message.chat_reactions ?? [];
  // Group by emoji, in the order each emoji was first used.
  const groups = new Map<string, string[]>();
  for (const r of [...list].sort((a, b) => a.created_at.localeCompare(b.created_at)))
    groups.set(r.emoji, [...(groups.get(r.emoji) ?? []), r.user_id]);
  // Emoji already there when the message appeared don't animate; new ones pop in.
  const initial = useRef<Set<string> | null>(null);
  if (initial.current === null) initial.current = new Set(groups.keys());
  if (!list.length) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {[...groups].map(([emoji, users]) => {
        const mine = users.includes(me.id);
        const names = users.map((u) => (u === me.id ? 'You' : (people.data?.get(u)?.name ?? 'Someone')));
        return (
          <ReactionChip
            key={emoji}
            fresh={!initial.current?.has(emoji)}
            touch={touch}
            onHold={onWho}
            count={users.length}
            disabled={!canReact}
            onClick={() => onToggle(emoji)}
            aria-pressed={mine}
            aria-label={`${emoji} ${users.length}: ${names.join(', ')}`}
            title={`${names.join(', ')} reacted with ${emoji}`}
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[12.5px] font-medium tabular-nums disabled:cursor-default',
              mine
                ? 'border-accent bg-accent-soft text-fg'
                : 'border-border bg-surface text-muted hover:border-border-strong',
            )}
          >
            <span className="text-[15px] leading-none">{emoji}</span>
            {users.length}
          </ReactionChip>
        );
      })}
      {canReact && (
        <EmojiPicker
          label="Pick a reaction"
          onPick={onToggle}
          trigger={
            <button
              type="button"
              aria-label="Add reaction"
              className="grid h-7 w-8 place-items-center rounded-full border border-dashed border-border text-muted hover:border-border-strong hover:text-fg"
            >
              <SmilePlus className="size-3.5" />
            </button>
          }
        />
      )}
    </div>
  );
}

const MAX_PICTURES = 4;

function Pictures({
  paths,
  urls,
  from,
  onOpen,
}: {
  paths: string[];
  urls: Map<string, string> | undefined;
  from: string;
  onOpen: (url: string) => void;
}) {
  return (
    <div className="mt-1 flex flex-wrap gap-1.5">
      {paths.map((p, i) => {
        const url = urls?.get(p);
        return url ? (
          <button
            key={p}
            type="button"
            onClick={() => onOpen(url)}
            className="inline-block overflow-hidden rounded-md border border-border"
            aria-label={`Open picture ${i + 1} from ${from}`}
          >
            <img
              src={url}
              alt=""
              loading="lazy"
              className="block max-h-48 max-w-[min(100%,320px)] object-contain"
            />
          </button>
        ) : (
          <span
            key={p}
            className="grid h-24 w-32 place-items-center rounded-md border border-dashed border-border text-[11.5px] text-faint"
          >
            {urls ? 'Picture removed' : 'Loading…'}
          </span>
        );
      })}
    </div>
  );
}

function PictureViewer({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Picture" size="xl">
      <div className="space-y-3">
        <img src={url} alt="" className="max-h-[70vh] w-full rounded-md object-contain" />
        <a
          href={safeHref(url)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline"
        >
          Open full size <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
    </Dialog>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="border-t border-border px-4 py-3 text-center text-[13px] text-muted">{children}</div>
  );
}

function ChannelDialog({
  channel,
  onClose,
  onCreated,
}: {
  channel: Channel | null;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const scope = useTeamScope();
  const [name, setName] = useState(channel?.name ?? '');
  const [description, setDescription] = useState(channel?.description ?? '');
  const [teamId, setTeamId] = useState<string | null>(channel ? channel.team_id : scope);
  const [postMode, setPostMode] = useState<Channel['post_mode']>(channel?.post_mode ?? 'everyone');
  const [notifyDefault, setNotifyDefault] = useState<NotifyLevel>(channel?.notify_default ?? 'mentions');
  const [archived, setArchived] = useState(channel?.archived ?? false);
  const [kind, setKind] = useState<Channel['kind']>(channel?.kind ?? 'text');
  const [busy, setBusy] = useState(false);
  const voice = kind === 'voice';

  const cleanName = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 40);

  const save = async () => {
    if (!cleanName) return toast.error('Give the channel a name');
    setBusy(true);
    const row = {
      name: cleanName,
      description: description.trim(),
      team_id: teamId,
      post_mode: postMode,
      notify_default: notifyDefault,
      archived,
    };
    const res = channel
      ? await sb.from('chat_channels').update(row).eq('id', channel.id).select('id').single()
      : await sb
          .from('chat_channels')
          .insert({ ...row, kind, created_by: me.id })
          .select('id')
          .single();
    setBusy(false);
    if (res.error) return toast.error(friendlyError(res.error));
    qc.invalidateQueries({ queryKey: ['chat'] });
    toast.success(channel ? 'Channel saved' : 'Channel created');
    if (!channel && res.data) onCreated(res.data.id as string);
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={
        channel ? `Edit ${channel.kind === 'voice' ? channel.name : channelLabel(channel)}` : 'New channel'
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy}>
            {channel ? 'Save' : 'Create channel'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!channel && (
          <Field label="Type">
            {() => (
              <Segmented
                value={kind}
                onChange={setKind}
                options={[
                  { value: 'text', label: 'Text', icon: <Hash className="size-4" /> },
                  { value: 'voice', label: 'Voice & video', icon: <Volume2 className="size-4" /> },
                ]}
              />
            )}
          </Field>
        )}
        <Field
          label="Name"
          required
          hint={
            cleanName && cleanName !== name
              ? `Will be saved as # ${cleanName}`
              : 'Lowercase, no spaces, e.g. build or programming'
          }
        >
          {(id) => (
            <Input id={id} autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field label="Description" optional>
          {(id) => (
            <Input
              id={id}
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
        {!channel && <TeamScopePicker value={teamId} onChange={setTeamId} perm="chat.manage_channels" />}
        {!voice && (
          <>
            <Field label="Who can post">
              {() => (
                <Segmented
                  value={postMode}
                  onChange={setPostMode}
                  options={[
                    { value: 'everyone', label: 'Everyone', icon: <Hash className="size-4" /> },
                    { value: 'moderators', label: 'Moderators only', icon: <Megaphone className="size-4" /> },
                  ]}
                />
              )}
            </Field>
            <Field
              label="Notify people about"
              hint="For people who haven't chosen for themselves (the bell in the channel's header)."
            >
              {() => (
                <Segmented
                  value={notifyDefault}
                  onChange={setNotifyDefault}
                  options={[
                    { value: 'all', label: 'All messages', icon: <Bell className="size-4" /> },
                    { value: 'mentions', label: '@mentions', icon: <AtSign className="size-4" /> },
                    { value: 'none', label: 'Nothing', icon: <BellOff className="size-4" /> },
                  ]}
                />
              )}
            </Field>
          </>
        )}
        {channel && (
          <Switch
            checked={archived}
            onChange={setArchived}
            label="Archived"
            description={
              voice
                ? 'Hides the voice channel and stops new calls. Its call record is kept.'
                : 'Hides the channel and stops new messages. Old messages are kept and can still be read.'
            }
          />
        )}
        {channel && !voice && <Slot name="chat.channel-settings" props={{ channel }} />}
        {voice && (
          <p className="text-[12.5px] text-muted">
            Calls run on LiveKit and aren't recorded. Everyone who can see the channel sees who's in a call
            and can join, and joins and leaves are kept in the channel's activity list.
          </p>
        )}
        <ScopeVisibility
          teamId={teamId}
          suffix="(every channel can be read by everyone in it, including mentors; there are no private channels)"
        />
      </div>
    </Dialog>
  );
}
