/**
 * QR labels for parts bins and parts (Tundra Tech customization, CUSTOMIZATIONS.md).
 * - A bin label opens /inventory?bin=<bin>: the list shows just what's in that bin.
 * - A part label opens /inventory?part=<id>: a card with big buttons to take or return one, made for a phone held in
 *   the other hand.
 */
import { useState } from 'react';
import { Minus, PackageOpen, Plus, ShoppingCart, X } from 'lucide-react';
import { Badge, Button, Dialog, IconButton, QrLabelsDialog, Segmented, siteUrl } from '@teamhub/ui';
import { canWith, isModuleEnabled, useMe } from '@teamhub/sdk';
import { isLow, type Part } from './data';

export const binsOf = (parts: Part[]) =>
  [...new Set(parts.map((p) => p.location?.trim()).filter((b): b is string => !!b))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );

export function InventoryLabels({ parts, onClose }: { parts: Part[]; onClose: () => void }) {
  const bins = binsOf(parts);
  const [kind, setKind] = useState<'bins' | 'parts'>(bins.length ? 'bins' : 'parts');
  const labels =
    kind === 'bins'
      ? bins.map((b) => ({
          key: b,
          url: siteUrl(`inventory?bin=${encodeURIComponent(b)}`),
          title: b,
          sub: `${parts.filter((p) => p.location?.trim() === b).length} parts`,
        }))
      : parts.map((p) => ({
          key: p.id,
          url: siteUrl(`inventory?part=${p.id}`),
          title: p.name,
          sub: [p.sku, p.location && `Bin ${p.location}`].filter(Boolean).join(' · '),
        }));
  return (
    <QrLabelsDialog
      title={kind === 'bins' ? 'Bin labels' : 'Part labels'}
      intro={
        kind === 'bins'
          ? 'Stick one on each bin or drawer. Scanning it shows what should be inside and how many are left.'
          : 'For parts that come and go (motors, servos, hubs). Scanning one opens it with big buttons to take or return one. Prints the parts in the list right now, so search or filter first for fewer.'
      }
      labels={labels}
      onClose={onClose}
    >
      <Segmented
        className="mb-3"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'bins', label: `Bins (${bins.length})` },
          { value: 'parts', label: `Parts (${parts.length})` },
        ]}
      />
    </QrLabelsDialog>
  );
}

/** Shown above the list after scanning a bin label. */
export function BinBanner({ bin, count, onClear }: { bin: string; count: number; onClear: () => void }) {
  return (
    <div className="mx-auto mt-3 flex max-w-6xl items-center gap-3 px-4 sm:px-6" data-bin-banner>
      <div className="flex flex-1 items-center gap-3 rounded-lg border border-accent/40 bg-accent-soft px-3 py-2">
        <PackageOpen className="size-5 shrink-0 text-accent" />
        <p className="min-w-0 flex-1 text-[13.5px]">
          <span className="font-semibold">Bin {bin}</span> · {count === 1 ? '1 part' : `${count} parts`}
        </p>
        <IconButton label="Show all bins" size="sm" onClick={onClear}>
          <X className="size-4" />
        </IconButton>
      </div>
    </div>
  );
}

/** A scanned part label. */
export function ScannedPart({
  part,
  onAdjust,
  onRequestMore,
  onClose,
}: {
  part: Part | null;
  onAdjust: (p: Part, d: number) => void;
  onRequestMore: (p: Part) => void;
  onClose: () => void;
}) {
  const me = useMe();
  if (!part)
    return (
      <Dialog
        open
        onOpenChange={(o) => !o && onClose()}
        title="Part not found"
        footer={<Button onClick={onClose}>Close</Button>}
      >
        <p className="text-[13.5px] text-muted">
          This label's part was deleted, or it belongs to a team you're not in.
        </p>
      </Dialog>
    );
  const can = canWith(me, 'inventory.edit_qty', part.team_id);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={part.name}
      description={
        [part.sku, part.vendor, part.location && `Bin ${part.location}`].filter(Boolean).join(' · ') ||
        undefined
      }
      size="sm"
      footer={
        <>
          {isModuleEnabled('purchases') && (isLow(part) || part.qty === 0) && (
            <Button icon={<ShoppingCart className="size-4" />} onClick={() => onRequestMore(part)}>
              Request more
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="flex items-center justify-center gap-5 py-3" data-scanned-part>
        {can && (
          <Button
            size="lg"
            className="h-16 w-24 text-[15px]"
            icon={<Minus className="size-5" />}
            disabled={part.qty === 0}
            onClick={() => onAdjust(part, -1)}
          >
            Take
          </Button>
        )}
        <div className="text-center">
          <p className={`tabular text-[44px] font-bold leading-none ${isLow(part) ? 'text-danger' : ''}`}>
            {part.qty}
          </p>
          <p className="mt-1 text-[12px] text-muted">left</p>
        </div>
        {can && (
          <Button
            size="lg"
            className="h-16 w-24 text-[15px]"
            icon={<Plus className="size-5" />}
            onClick={() => onAdjust(part, 1)}
          >
            Return
          </Button>
        )}
      </div>
      {isLow(part) && (
        <p className="text-center">
          <Badge tone="danger">Low stock{part.low_at != null ? `: reorder at ${part.low_at}` : ''}</Badge>
        </p>
      )}
      {part.notes && <p className="mt-3 text-[13px] text-muted">{part.notes}</p>}
    </Dialog>
  );
}
