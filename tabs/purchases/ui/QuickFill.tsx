/**
 * Quick filling "Request a purchase" (Tundra Tech customization, CUSTOMIZATIONS.md): suggestions under the Item box
 * from the common-parts list ('@teamhub/sdk/ftc-parts') and from requests still open, so the same thing isn't asked
 * for twice, and filling in from a pasted product link.
 */
import { ClipboardList } from 'lucide-react';
import { CommonParts, hasCommonParts, partFromLink, type CatalogPart } from '@teamhub/sdk/ftc-parts';
import type { PRequest } from './data';

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim();

/** What goes in the Item box for a part: supplier, name and part number, so whoever orders it finds the exact thing. */
export const itemText = (p: Partial<CatalogPart>) =>
  [
    p.vendor && !p.name?.toLowerCase().startsWith(p.vendor.toLowerCase()) ? p.vendor : null,
    p.name,
    p.sku && `(${p.sku})`,
  ]
    .filter(Boolean)
    .join(' ');

/** A pasted product link, as an Item text (null if the link tells us nothing useful). */
export function itemFromLink(url: string): string | null {
  const p = partFromLink(url);
  return p && (p.name || p.sku) ? itemText(p) : null;
}

export function RequestSuggestions({
  query,
  requests,
  onPick,
  onOpen,
}: {
  query: string;
  requests: PRequest[];
  onPick: (p: CatalogPart) => void;
  onOpen: (r: PRequest) => void;
}) {
  const q = norm(query);
  if (q.length < 2) return null;
  const words = q.split(' ');
  const open = requests
    .filter(
      (r) =>
        (r.status === 'requested' || r.status === 'ordered') && words.every((w) => norm(r.item).includes(w)),
    )
    .slice(0, 3);
  if (!open.length && !hasCommonParts(query)) return null;
  return (
    <div
      className="mt-1 overflow-hidden rounded-md border border-border bg-surface shadow-sm"
      data-request-suggestions
    >
      {open.length > 0 && (
        <>
          <p className="bg-bg-subtle px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
            Already requested
          </p>
          {open.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onOpen(r)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-bg-subtle"
            >
              <ClipboardList className="size-4 shrink-0 text-warning" />
              <span className="min-w-0 flex-1 truncate text-[13.5px]">{r.item}</span>
              <span className="shrink-0 text-[12px] text-muted">
                {r.qty} · {r.status === 'ordered' ? 'Ordered' : 'Needs ordering'} · Open
              </span>
            </button>
          ))}
        </>
      )}
      <CommonParts query={query} onPick={onPick} />
    </div>
  );
}
