/**
 * Recently used pages, kept on this device (Tundra Tech customization, quick access; CUSTOMIZATIONS.md). Loaded after
 * the first page opens, so it isn't part of what every page loads first.
 */
import { useSyncExternalStore } from 'react';

export interface RecentVisit {
  id: string;
  at: number;
}
const RECENT_MAX = 20;
const recentKey = (uid: string) => `teamhub:recent:${uid}`;
const listeners = new Set<() => void>();
const cache = new Map<string, RecentVisit[]>();

export function readRecent(uid: string): RecentVisit[] {
  if (!cache.has(uid)) {
    let list: RecentVisit[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(recentKey(uid)) ?? '[]') as unknown;
      if (Array.isArray(raw))
        list = raw.filter(
          (v): v is RecentVisit => !!v && typeof v.id === 'string' && typeof v.at === 'number',
        );
    } catch {
      /* private browsing or a broken value: start empty */
    }
    cache.set(uid, list);
  }
  return cache.get(uid)!;
}

function writeRecent(uid: string, list: RecentVisit[]) {
  cache.set(uid, list);
  try {
    localStorage.setItem(recentKey(uid), JSON.stringify(list));
  } catch {
    /* storage full or blocked: the list still works until the page closes */
  }
  for (const l of listeners) l();
}

export function clearRecent(uid: string) {
  writeRecent(uid, []);
}

/** The recently used pages on this device, newest first, kept up to date. */
export function useRecent(uid: string): RecentVisit[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => readRecent(uid),
    () => readRecent(uid),
  );
}

/** Puts a page first in the list (Shell, through quick.tsx's useTrackRecent). */
export function noteVisit(uid: string, id: string) {
  const list = readRecent(uid);
  if (list[0]?.id === id) return;
  writeRecent(uid, [{ id, at: Date.now() }, ...list.filter((v) => v.id !== id)].slice(0, RECENT_MAX));
}
