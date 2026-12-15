/**
 * Who's where, beside the menu items, and the status button at the bottom of the menu (Tundra Tech customization,
 * CUSTOMIZATIONS.md). Rendered by the shell through the "core.sidebar.item" and "core.sidebar.footer" slots.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Check, EyeOff, MinusCircle } from 'lucide-react';
import { Avatar, Popover, cn, toast } from '@teamhub/ui';
import { friendlyError, useMe, usePeople, useSupabase } from '@teamhub/sdk';
import { STATUS_LABEL, isOnline, tabName, usePresence, type Presence, type Status } from './presence';

const DOT: Record<Status | 'offline', string> = {
  online: 'bg-success',
  dnd: 'bg-danger',
  invisible: 'bg-faint',
  offline: 'bg-faint',
};

/** Small faces of the people on this tab right now (not you), beside its menu item. */
export function TabPresence({ moduleId }: { moduleId: string }) {
  const me = useMe();
  const presence = usePresence();
  const people = usePeople();
  const here = (presence.data ?? []).filter((p) => p.tab === moduleId && p.user_id !== me.id && isOnline(p));
  if (!here.length) return null;
  const names = here.map((p) => people.data?.get(p.user_id)?.name ?? 'Someone');
  return (
    <span
      className="ml-1.5 inline-flex shrink-0 -space-x-1.5 align-middle"
      title={`Here now: ${names.join(', ')}`}
      data-tab-presence={moduleId}
    >
      {here.slice(0, 3).map((p, i) => (
        <Avatar
          key={p.user_id}
          name={names[i]}
          src={people.data?.get(p.user_id)?.avatarUrl}
          size={16}
          className="ring-2 ring-surface"
        />
      ))}
      {here.length > 3 && (
        <span className="grid size-4 place-items-center rounded-full bg-bg-subtle text-[9px] font-semibold text-muted ring-2 ring-surface">
          +{here.length - 3}
        </span>
      )}
      <span className="sr-only">{`${here.length} here now`}</span>
    </span>
  );
}

const CHOICES: { value: Status; hint: string }[] = [
  { value: 'online', hint: 'People see you and which tab you’re in.' },
  { value: 'dnd', hint: 'People see you’re busy. Phone notifications pause; the bell still fills up.' },
  { value: 'invisible', hint: 'You look offline and nobody sees where you are.' },
];

/** Bottom of the menu: your status, and who's online and where. (The heartbeat runs in ShellOverlay.) */
export function StatusFooter({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const sb = useSupabase();
  const qc = useQueryClient();
  const presence = usePresence();
  const people = usePeople();
  const [open, setOpen] = useState(false);
  const all = presence.data ?? [];
  const mine: Status = all.find((p) => p.user_id === me.id)?.status ?? 'online';
  const others = all
    .filter((p) => p.user_id !== me.id && isOnline(p))
    .sort((a, b) =>
      (people.data?.get(a.user_id)?.name ?? '').localeCompare(people.data?.get(b.user_id)?.name ?? ''),
    );
  const set = async (status: Status) => {
    const { error } = await sb.rpc('chat_set_status', { p_status: status });
    if (error) return toast.error(friendlyError(error));
    qc.setQueryData<Presence[]>(['chat', 'presence'], (list) =>
      list?.some((p) => p.user_id === me.id)
        ? list.map((p) => (p.user_id === me.id ? { ...p, status } : p))
        : [...(list ?? []), { user_id: me.id, status, tab: null, seen_at: null }],
    );
    toast.success(
      status === 'online' ? 'You’re online' : status === 'dnd' ? 'Do not disturb is on' : 'You’re invisible',
    );
  };
  return (
    <Popover
      align="end"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          className="flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] text-fg/85 hover:bg-bg-subtle"
          data-status-button
        >
          <span className={cn('size-2.5 shrink-0 rounded-full', DOT[mine])} aria-hidden />
          <span className="flex-1 truncate text-left">
            {STATUS_LABEL[mine]}
            <span className="text-muted">
              {' '}
              · {others.length ? `${others.length} online` : 'nobody else online'}
            </span>
          </span>
        </button>
      }
    >
      <div className="w-72 max-w-full p-0.5" data-status-panel>
        <p className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-faint">
          Your status
        </p>
        {CHOICES.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => void set(c.value)}
            className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-bg-subtle"
            aria-pressed={mine === c.value}
          >
            {c.value === 'invisible' ? (
              <EyeOff className="mt-0.5 size-3.5 shrink-0 text-muted" />
            ) : c.value === 'dnd' ? (
              <MinusCircle className="mt-0.5 size-3.5 shrink-0 text-danger" />
            ) : (
              <span className={cn('mt-1 size-2.5 shrink-0 rounded-full', DOT.online)} />
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium">{STATUS_LABEL[c.value]}</span>
              <span className="block text-[12px] text-muted">{c.hint}</span>
            </span>
            {mine === c.value && <Check className="mt-0.5 size-4 shrink-0 text-accent" />}
          </button>
        ))}
        <p className="mt-1 border-t border-border px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
          Online now
        </p>
        {others.length ? (
          <ul className="relative max-h-64 overflow-y-auto">
            {others.map((p) => {
              const person = people.data?.get(p.user_id);
              return (
                <li key={p.user_id}>
                  <Link
                    to={p.tab === 'home' ? '/' : `/${p.tab}`}
                    onClick={() => (setOpen(false), onNavigate?.())}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-bg-subtle"
                  >
                    <span className="relative">
                      <Avatar name={person?.name ?? 'Someone'} src={person?.avatarUrl} size={22} />
                      <span
                        className={cn(
                          'absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-surface',
                          DOT[p.status],
                        )}
                      />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px]">{person?.name ?? 'Someone'}</span>
                    <span className="shrink-0 text-[12px] text-muted">{p.tab ? tabName(p.tab) : ''}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-2 pb-1.5 text-[12.5px] text-muted">Nobody else has TeamHub open right now.</p>
        )}
        <p className="border-t border-border px-2 pb-1 pt-2 text-[11.5px] text-faint">
          Everyone signed in sees who’s online and which tab they’re in (never what’s open inside it). No
          history is kept.
        </p>
      </div>
    </Popover>
  );
}
