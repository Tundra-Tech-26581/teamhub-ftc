import { useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { Reply, SmilePlus } from 'lucide-react';
import { Avatar, BareButton, Dialog, Sheet, cn, type MenuItem } from '@teamhub/ui';
import { usePeople } from '@teamhub/sdk';
import { EmojiPicker, QUICK_REACTIONS } from './Emoji';
import type { Reaction } from './data';

const HOLD_MS = 450;
const SWIPE_REPLY = 56;

const buzz = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {}
};

/**
 * Phone gestures for a message: press and hold opens its actions, swipe right replies. Vertical scrolling is left
 * alone. Returns the touch handlers and how far the row is being dragged (for the swipe animation).
 */
export function useMessageGestures(opts: { enabled: boolean; onHold: () => void; onSwipe?: () => void }) {
  const [dx, setDx] = useState(0);
  const dxNow = useRef(0);
  const held = useRef(false);
  const s = useRef<{
    x: number;
    y: number;
    mode: 'wait' | 'swipe' | 'scroll' | 'held';
    timer: number;
  } | null>(null);
  const move = (v: number) => {
    dxNow.current = v;
    setDx(v);
  };
  const end = () => {
    const cur = s.current;
    s.current = null;
    if (!cur) return;
    window.clearTimeout(cur.timer);
    if (cur.mode === 'swipe') {
      if (dxNow.current >= SWIPE_REPLY && opts.onSwipe) {
        buzz(10);
        opts.onSwipe();
      }
      move(0);
    }
  };
  if (!opts.enabled) return { dx: 0, handlers: {} };
  const handlers = {
    onTouchStart: (e: TouchEvent) => {
      if (e.touches.length !== 1) return end();
      held.current = false;
      const t = e.touches[0];
      const cur = { x: t.clientX, y: t.clientY, mode: 'wait' as const, timer: 0 };
      s.current = cur;
      cur.timer = window.setTimeout(() => {
        if (s.current === cur && cur.mode === 'wait') {
          s.current = { ...cur, mode: 'held' };
          held.current = true;
          buzz(15);
          opts.onHold();
        }
      }, HOLD_MS);
    },
    onTouchMove: (e: TouchEvent) => {
      const cur = s.current;
      if (!cur) return;
      const t = e.touches[0];
      const x = t.clientX - cur.x;
      const y = t.clientY - cur.y;
      if (cur.mode === 'wait' && (Math.abs(x) > 8 || Math.abs(y) > 8)) {
        window.clearTimeout(cur.timer);
        cur.mode = opts.onSwipe && x > 8 && Math.abs(x) > Math.abs(y) * 1.5 ? 'swipe' : 'scroll';
      }
      if (cur.mode === 'swipe') move(Math.max(0, Math.min(80, x)));
    },
    onTouchEnd: end,
    onTouchCancel: end,
    // Stops the phone's own long-press menu (text selection, "copy link") from opening on top of ours.
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
    // The tap that ends a press-and-hold isn't also a click (on a link, picture or reaction).
    onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (!held.current) return;
      held.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
  return { dx, handlers };
}

/** The reply arrow that appears behind a message while it is swiped. */
export function SwipeHint({ dx }: { dx: number }) {
  if (!dx) return null;
  return (
    <span
      aria-hidden
      className={cn(
        'absolute left-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full transition-colors',
        dx >= SWIPE_REPLY ? 'bg-accent text-white' : 'bg-bg-subtle text-muted',
      )}
      style={{ opacity: Math.min(1, dx / SWIPE_REPLY) }}
    >
      <Reply className="size-4" />
    </span>
  );
}

/** Bottom sheet with a message's actions, opened by press-and-hold on phones. */
export function MessageSheet({
  open,
  onClose,
  preview,
  canReact,
  onReact,
  items,
}: {
  open: boolean;
  onClose: () => void;
  preview: ReactNode;
  canReact: boolean;
  onReact: (emoji: string) => void;
  items: (MenuItem | false | null)[];
}) {
  const run = (f?: () => void) => {
    onClose();
    if (f) setTimeout(f, 0);
  };
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()} title="Message" side="bottom">
      <div className="space-y-3 p-3">
        <div className="line-clamp-3 rounded-md bg-bg-subtle px-3 py-2 text-[13px] text-muted">{preview}</div>
        {canReact && (
          <div className="flex items-center justify-between gap-1">
            {QUICK_REACTIONS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => run(() => onReact(e))}
                aria-label={`React with ${e}`}
                className="grid size-11 place-items-center rounded-full bg-bg-subtle text-[20px] leading-none active:scale-90"
              >
                {e}
              </button>
            ))}
            <EmojiPicker
              label="Pick a reaction"
              onPick={(e) => run(() => onReact(e))}
              trigger={
                <button
                  type="button"
                  aria-label="More reactions"
                  className="grid size-11 place-items-center rounded-full bg-bg-subtle text-muted"
                >
                  <SmilePlus className="size-5" />
                </button>
              }
            />
          </div>
        )}
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
          {items.filter(Boolean).map((it, i) => {
            const item = it as MenuItem;
            return (
              <li key={i}>
                <BareButton
                  type="button"
                  disabled={item.disabled}
                  onClick={() => run(item.onSelect)}
                  className={cn(
                    'flex w-full items-center gap-3 px-4 py-3 text-left text-[14.5px] active:bg-bg-subtle [&_svg]:size-[18px]',
                    item.danger && 'text-danger',
                  )}
                >
                  <span className="text-muted">{item.icon}</span>
                  {item.label}
                </BareButton>
              </li>
            );
          })}
        </ul>
      </div>
    </Sheet>
  );
}

/** Who reacted with what (phones can't hover the reaction buttons). */
export function ReactionsWho({ reactions, onClose }: { reactions: Reaction[]; onClose: () => void }) {
  const people = usePeople();
  const groups = new Map<string, string[]>();
  for (const r of [...reactions].sort((a, b) => a.created_at.localeCompare(b.created_at)))
    groups.set(r.emoji, [...(groups.get(r.emoji) ?? []), r.user_id]);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Reactions">
      <ul className="space-y-3">
        {[...groups].map(([emoji, users]) => (
          <li key={emoji}>
            <p className="mb-1 flex items-center gap-2 text-[13px] font-semibold">
              <span className="text-[18px] leading-none">{emoji}</span>
              {users.length}
            </p>
            <ul className="space-y-1 pl-1">
              {users.map((u) => {
                const p = people.data?.get(u);
                return (
                  <li key={u} className="flex items-center gap-2 text-[13.5px]">
                    <Avatar name={p?.name ?? 'Someone'} src={p?.avatarUrl} size={22} />
                    {p?.name ?? 'Someone'}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
