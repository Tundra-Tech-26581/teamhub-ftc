/**
 * Offline queue for scouting entries. Submit always succeeds instantly: the entry goes into this phone's queue
 * (localStorage) and uploads in the background, right away when there's signal, otherwise when the connection comes
 * back (and every 15 s while anything is waiting). Each entry's id is made on the phone, so a retry after a dropped
 * response can never create a duplicate.
 */
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalStorage, useSupabase } from '@teamhub/sdk';
import type { FormValues } from '@teamhub/ui';
import { uploadOutcome } from '../flow';
import type { Kind } from './stats';

export interface QueuedEntry {
  id: string;
  template_id: string;
  template_version: number;
  kind: Kind;
  season: string;
  event_code: string;
  match_label: string | null;
  team_number: number;
  data: FormValues;
  scout: string;
  queued_at: string;
  /** Set when the server refused the entry for a reason a retry won't fix. */
  problem?: string;
}

const KEY = 'teamhub-scout-outbox';
let flushing = false;

function read(): QueuedEntry[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as QueuedEntry[];
  } catch {
    return [];
  }
}

export function useOutbox() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const [items, setItems] = useLocalStorage<QueuedEntry[]>(KEY, []);
  // Re-read storage at each step: another tab, or an earlier flush, may have changed it.
  const update = (fn: (cur: QueuedEntry[]) => QueuedEntry[]) => setItems(fn(read()));

  const flush = async () => {
    if (flushing || !read().some((e) => !e.problem)) return;
    flushing = true;
    let uploaded = 0;
    try {
      for (const e of read().filter((x) => !x.problem)) {
        const { problem: _p, queued_at: _q, ...row } = e;
        const { error } = await sb.from('sct_entries').insert(row);
        const outcome = uploadOutcome(error);
        if (outcome === 'uploaded') {
          uploaded++;
          update((cur) => cur.filter((x) => x.id !== e.id));
        } else if (outcome === 'needs-attention') {
          update((cur) =>
            cur.map((x) =>
              x.id === e.id ? { ...x, problem: error?.message ?? 'Refused by the server' } : x,
            ),
          );
        } else break; // No connection: stop and try again later, keeping the order.
      }
    } finally {
      flushing = false;
      if (uploaded) qc.invalidateQueries({ queryKey: ['scouting', 'entries'] });
    }
  };

  const add = (e: QueuedEntry) => {
    update((cur) => [...cur, e]);
    void flush();
  };
  const remove = (id: string) => update((cur) => cur.filter((x) => x.id !== id));
  const retry = (id: string) => (
    update((cur) => cur.map((x) => (x.id === id ? { ...x, problem: undefined } : x))),
    void flush()
  );

  const waiting = items.filter((e) => !e.problem).length;
  useEffect(() => {
    const go = () => void flush();
    window.addEventListener('online', go);
    const t = waiting ? setInterval(go, 15_000) : undefined;
    if (waiting) go();
    return () => {
      window.removeEventListener('online', go);
      if (t) clearInterval(t);
    };
  }, [waiting]);

  return { items, waiting, add, remove, retry, flush };
}

/** Keeps the phone's screen on while scouting (where the browser allows it), so it doesn't lock mid-match. */
export function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const get = async () => {
      try {
        const l = await (
          navigator as Navigator & {
            wakeLock: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
          }
        ).wakeLock.request('screen');
        if (cancelled) void l.release();
        else lock = l;
      } catch {
        // Not allowed (battery saver, insecure page): the screen just follows its normal timeout.
      }
    };
    void get();
    // The lock is dropped when the page is hidden; take it again on return.
    const vis = () => document.visibilityState === 'visible' && void get();
    document.addEventListener('visibilitychange', vis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', vis);
      void lock?.release();
    };
  }, [on]);
}
