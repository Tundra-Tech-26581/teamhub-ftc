/** Counting new chat messages the way they look (Tundra Tech customization). */
import { describe, expect, it } from 'vitest';
import { continues, countNew } from './grouping';

const t0 = Date.parse('2026-12-14T18:00:00Z');
const msg = (author: string, minute: number, reply_to: string | null = null) => ({
  author,
  reply_to,
  created_at: new Date(t0 + minute * 60_000).toISOString(),
});

describe('countNew', () => {
  const seen = [msg('ana', 0), msg('ben', 1)];
  const since = seen[1].created_at;

  it('counts 55 lines sent one Enter at a time as one', () => {
    const burst = Array.from({ length: 55 }, (_, i) => msg('cal', 2 + i * 0.05));
    expect(countNew([...seen, ...burst], since)).toBe(1);
  });

  it('counts each person, and the same person again after a break or a reply', () => {
    const list = [
      ...seen,
      msg('cal', 2),
      msg('cal', 2.5),
      msg('dee', 3),
      msg('cal', 4),
      msg('cal', 12),
      msg('cal', 12.2, 'x'),
    ];
    expect(countNew(list, since)).toBe(5); // cal, dee, cal, cal after 8 minutes, cal's reply
  });

  it('counts a run that carries on from a message you had already seen', () => {
    expect(countNew([...seen, msg('ben', 1.5), msg('ben', 2)], since)).toBe(1);
  });

  it('never counts older messages (like ones loaded by "Show older messages")', () => {
    const older = Array.from({ length: 55 }, (_, i) => msg(i % 2 ? 'ana' : 'ben', -100 + i));
    expect(countNew([...older, ...seen], since)).toBe(0);
    expect(countNew(seen, null)).toBe(0);
  });
});

describe('continues', () => {
  it('is false for the first message, another person, a reply, or 5 minutes later', () => {
    expect(continues(undefined, msg('ana', 0))).toBe(false);
    expect(continues(msg('ana', 0), msg('ben', 1))).toBe(false);
    expect(continues(msg('ana', 0), msg('ana', 1, 'r'))).toBe(false);
    expect(continues(msg('ana', 0), msg('ana', 5))).toBe(false);
    expect(continues(msg('ana', 0), msg('ana', 4.9))).toBe(true);
  });
});
