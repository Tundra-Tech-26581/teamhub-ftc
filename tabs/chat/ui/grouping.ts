/**
 * How the chat groups messages (Tundra Tech customization, CUSTOMIZATIONS.md). Kept apart from the screens so it can
 * be tested on its own.
 */

interface Msg {
  author: string | null;
  reply_to: string | null;
  created_at: string;
}

/**
 * A message shown under the one before it, without its own name: same person, within 5 minutes, not a reply. Pressing
 * Enter sends, so several lines typed that way arrive as several messages that look like one.
 */
export function continues(prev: Msg | undefined, m: Msg): boolean {
  return (
    !!prev &&
    prev.author === m.author &&
    !m.reply_to &&
    new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60_000
  );
}

/**
 * New messages since `since` (a created_at), counted the way they look: a run from one person counts once, also when
 * it carries on from a message you'd already seen.
 */
export function countNew(list: Msg[], since: string | null): number {
  if (!since) return 0;
  return list.filter((m, i) => {
    if (m.created_at <= since) return false;
    const prev = list[i - 1];
    return !(prev && prev.created_at > since && continues(prev, m));
  }).length;
}
