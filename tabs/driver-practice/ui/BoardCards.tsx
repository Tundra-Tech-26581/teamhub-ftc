/** Choose and order the team board's cards (Tundra Tech customization; see Board.tsx). Saved on this screen only. */
import { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Button, Checkbox, Dialog, IconButton } from '@teamhub/ui';
import { BOARD_DEFAULT, boardCards, currentCardKeys } from './Board';

export function BoardCardsDialog({
  cards,
  onSave,
  onClose,
}: {
  cards: string[];
  onSave: (cards: string[]) => void;
  onClose: () => void;
}) {
  const all = boardCards();
  const known = new Set(all.map((c) => c.key));
  const [on, setOn] = useState(() => currentCardKeys(cards).filter((k) => known.has(k)));
  // Picked cards first, in their order; then the rest.
  const list = [...on.map((k) => all.find((c) => c.key === k)!), ...all.filter((c) => !on.includes(c.key))];
  const move = (k: string, d: -1 | 1) => {
    const i = on.indexOf(k);
    const j = i + d;
    if (i < 0 || j < 0 || j >= on.length) return;
    const n = [...on];
    [n[i], n[j]] = [n[j], n[i]];
    setOn(n);
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Board cards"
      description="Cards with nothing to show stay hidden on the board (no low stock, no open repairs…). Saved on this screen only."
      footer={
        <>
          <Button onClick={() => setOn(BOARD_DEFAULT.filter((k) => known.has(k)))}>Reset</Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              onSave(on);
              onClose();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <ul className="divide-y divide-border rounded-md border border-border">
        {list.map((c) => {
          const picked = on.includes(c.key);
          const i = on.indexOf(c.key);
          return (
            <li key={c.key} className="flex items-center gap-2 px-3 py-1.5" data-card-row={c.key}>
              <div className="min-w-0 flex-1">
                <Checkbox
                  checked={picked}
                  onChange={(v) => setOn(v ? [...on, c.key] : on.filter((k) => k !== c.key))}
                  label={c.title}
                />
              </div>
              {picked && (
                <>
                  <IconButton
                    label={`Move ${c.title} up`}
                    size="sm"
                    disabled={i === 0}
                    onClick={() => move(c.key, -1)}
                  >
                    <ArrowUp className="size-4" />
                  </IconButton>
                  <IconButton
                    label={`Move ${c.title} down`}
                    size="sm"
                    disabled={i === on.length - 1}
                    onClick={() => move(c.key, 1)}
                  >
                    <ArrowDown className="size-4" />
                  </IconButton>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
