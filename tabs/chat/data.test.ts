import { beforeEach, describe, expect, it } from 'vitest';

// data.ts only touches localStorage and window events; a tiny stand-in is enough here.
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
  window: { dispatchEvent: () => true },
});
const { hasDraft, loadDraft, markSeen, readSeen, saveDraft, unreadCounts } = await import('./ui/data');

describe('chat unread counts and drafts', () => {
  beforeEach(() => store.clear());
  const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

  it('counts other people’s messages since this device last read each channel', () => {
    const latest = [
      { channel_id: 'a', author: 'them', created_at: at(1) },
      { channel_id: 'a', author: 'me', created_at: at(2) },
      { channel_id: 'a', author: 'them', created_at: at(30) },
      { channel_id: 'b', author: 'them', created_at: at(5) },
    ];
    store.set('teamhub-seen:chat:a', JSON.stringify(Date.now() - 10 * 60_000));
    const c = unreadCounts(latest, 'me');
    expect(c.get('a')).toBe(1);
    expect(c.get('b')).toBe(1);
    markSeen(['a', 'b']);
    expect(readSeen('a')).toBeGreaterThan(Date.now() - 1000);
    expect(unreadCounts(latest, 'me').size).toBe(0);
  });

  it('keeps drafts per channel, with shared hub items, and forgets empty ones', () => {
    saveDraft('a', { text: 'half a thought #Drive base', items: [['Drive base', 'inventory:part:1']] });
    expect(loadDraft('a')).toEqual({
      text: 'half a thought #Drive base',
      items: [['Drive base', 'inventory:part:1']],
    });
    expect(hasDraft('b')).toBe(false);
    saveDraft('a', { text: '   ', items: [] });
    expect(hasDraft('a')).toBe(false);
    store.set('teamhub-chat-draft:c', 'not json');
    expect(loadDraft('c')).toBeNull();
  });
});
