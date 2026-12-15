/**
 * Status and "where people are" (Tundra Tech customization, CUSTOMIZATIONS.md). The open app sends a heartbeat every
 * 30 seconds with the tab on screen (just the tab, like "driver-practice"); someone counts as online for 75 seconds
 * after their last one. Invisible people aren't shown to anyone else (the database hides them).
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { runtime, useSession, useSupabase } from '@teamhub/sdk';

export type Status = 'online' | 'dnd' | 'invisible';
export interface Presence {
  user_id: string;
  status: Status;
  tab: string | null;
  seen_at: string | null;
}

export const ONLINE_FOR = 75_000;
const BEAT = 30_000;
export const STATUS_LABEL: Record<Status, string> = {
  online: 'Online',
  dnd: 'Do not disturb',
  invisible: 'Invisible',
};

export const isOnline = (p: Presence, now = Date.now()) =>
  !!p.tab && !!p.seen_at && now - new Date(p.seen_at).getTime() < ONLINE_FOR;

/** Everyone's status (except invisible people), refreshed every 30 seconds. */
export function usePresence() {
  const sb = useSupabase();
  const { me } = useSession();
  return useQuery({
    queryKey: ['chat', 'presence'],
    enabled: !!me?.isActive,
    refetchInterval: BEAT,
    meta: { persist: false },
    queryFn: async () => {
      const { data, error } = await sb.from('chat_presence').select('user_id, status, tab, seen_at');
      if (error) throw error;
      return (data ?? []) as Presence[];
    },
  });
}

/** The tab a page belongs to: the first part of its address ("home" for Home). */
export const tabOf = (pathname: string) => {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const first = pathname.slice(base.length).split('/').filter(Boolean)[0] ?? 'home';
  return /^[a-z][a-z0-9-]{0,40}$/.test(first) ? first : 'home';
};

/** A tab's name for people ("Driver Practice"), from the menu. */
export function tabName(tab: string): string {
  if (tab === 'home') return 'Home';
  if (tab === 'people') return 'People';
  if (tab === 'links') return 'Links';
  if (tab === 'admin') return 'Admin';
  return runtime().modules.find((m) => m.manifest.id === tab)?.manifest.name ?? 'TeamHub';
}

/** Sends the heartbeat while TeamHub is on screen; says "not here" when it's hidden. Used once, in the menu. */
export function useHeartbeat() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const { me } = useSession();
  const tab = tabOf(useLocation().pathname);
  useEffect(() => {
    if (!me?.isActive) return;
    const beat = () => {
      const here = document.visibilityState === 'visible';
      void sb.rpc('chat_set_presence', { p_tab: here ? tab : null }).then(() => {
        if (here) qc.invalidateQueries({ queryKey: ['chat', 'presence'] });
      });
    };
    beat();
    const t = setInterval(() => document.visibilityState === 'visible' && beat(), BEAT);
    document.addEventListener('visibilitychange', beat);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [tab, me?.isActive, sb, qc]);
}
