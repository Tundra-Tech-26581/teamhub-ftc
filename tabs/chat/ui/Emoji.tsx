import { useState, type ReactNode } from 'react';
import { Popover, cn } from '@teamhub/ui';

/**
 * Emoji are message content that people choose (reactions and text), not interface icons, so they don't break the
 * "Lucide icons only" rule for TeamHub's own buttons. See CUSTOMIZATIONS.md.
 */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '👀', '✅'];

export const EMOJI_GROUPS: { label: string; emoji: string[] }[] = [
  {
    label: 'Reactions',
    emoji: ['👍', '👎', '❤️', '😂', '🎉', '👀', '✅', '❌', '🔥', '💯', '🙏', '👏', '🙌', '💪', '🤝', '⭐'],
  },
  {
    label: 'Faces',
    emoji: [
      '😀',
      '😁',
      '😅',
      '🤣',
      '😊',
      '🙂',
      '😉',
      '😍',
      '🤩',
      '😎',
      '🤔',
      '🤨',
      '😐',
      '😬',
      '🙄',
      '😮',
      '😯',
      '😴',
      '😭',
      '😤',
      '😱',
      '🥳',
      '🤯',
      '🫡',
    ],
  },
  {
    label: 'Robotics',
    emoji: [
      '🤖',
      '⚙️',
      '🔧',
      '🔩',
      '🛠️',
      '🪛',
      '🔋',
      '🔌',
      '💻',
      '🧠',
      '📐',
      '📏',
      '🧪',
      '🏆',
      '🥇',
      '🚀',
      '📸',
      '📅',
      '⏰',
      '📝',
    ],
  },
  {
    label: 'Other',
    emoji: ['☕', '🍕', '🍩', '❄️', '🏔️', '🐻', '🦊', '🎮', '🎵', '💡', '⚠️', '❓', '❗', '➕', '👋', '✌️'],
  },
];

/** A grid of emoji in a popover. Used for reactions and for adding emoji to a message. */
export function EmojiPicker({
  trigger,
  onPick,
  label,
}: {
  trigger: ReactNode;
  onPick: (emoji: string) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      align="end"
      className="w-[min(18rem,calc(100vw-1rem))]"
    >
      <div role="group" aria-label={label} className="relative max-h-72 space-y-2 overflow-y-auto">
        {EMOJI_GROUPS.map((g) => (
          <div key={g.label}>
            <p className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-faint">{g.label}</p>
            <div className="grid grid-cols-8 gap-0.5">
              {g.emoji.map((e) => (
                <button
                  key={e}
                  type="button"
                  aria-label={e}
                  onClick={() => {
                    onPick(e);
                    setOpen(false);
                  }}
                  className={cn(
                    'grid size-8 place-items-center rounded-md text-[19px] leading-none hover:bg-bg-subtle focus-visible:bg-bg-subtle',
                  )}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Popover>
  );
}
