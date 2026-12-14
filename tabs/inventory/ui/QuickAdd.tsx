/**
 * Quick adding in "Add a part" (Tundra Tech customization, CUSTOMIZATIONS.md): suggestions under the Name box from
 * the common-parts list (catalog.ts) and from the team's own inventory, and the supplier list for the Vendor box.
 */
import { PackageCheck, Sparkles } from 'lucide-react';
import { VENDORS, searchCatalog, type CatalogPart } from './catalog';
import type { Part } from './data';

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function PartSuggestions({
  query,
  parts,
  onPick,
  onOpen,
}: {
  query: string;
  parts: Part[];
  onPick: (p: CatalogPart) => void;
  onOpen: (p: Part) => void;
}) {
  const q = norm(query);
  if (q.length < 2) return null;
  const words = q.split(' ');
  const mine = parts
    .filter((p) => words.every((w) => norm(`${p.name} ${p.sku ?? ''}`).includes(w)))
    .slice(0, 3);
  const common = searchCatalog(query, 6).filter((c) => !mine.some((p) => p.sku && p.sku === c.sku));
  if (!mine.length && !common.length) return null;
  return (
    <div
      className="mt-1 overflow-hidden rounded-md border border-border bg-surface shadow-sm"
      data-part-suggestions
    >
      {mine.length > 0 && (
        <>
          <p className="bg-bg-subtle px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
            Already in your inventory
          </p>
          {mine.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpen(p)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-bg-subtle"
            >
              <PackageCheck className="size-4 shrink-0 text-success" />
              <span className="min-w-0 flex-1 truncate text-[13.5px]">{p.name}</span>
              <span className="shrink-0 text-[12px] text-muted">
                {p.qty} left{p.location ? ` · ${p.location}` : ''} · Open
              </span>
            </button>
          ))}
        </>
      )}
      {common.length > 0 && (
        <>
          <p className="bg-bg-subtle px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
            Common parts: fills in the details
          </p>
          {common.map((c) => (
            <button
              key={c.sku}
              type="button"
              onClick={() => onPick(c)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-bg-subtle"
            >
              <Sparkles className="size-4 shrink-0 text-accent" />
              <span className="min-w-0 flex-1 text-[13.5px]">{c.name}</span>
              <span className="hidden shrink-0 text-[12px] text-muted sm:inline">
                {c.vendor} · {c.sku}
              </span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}

/** Suppliers for the Vendor box: common FTC suppliers plus any the team has typed before. */
export function VendorOptions({ id, parts }: { id: string; parts: Part[] }) {
  const names = [
    ...new Set([
      ...VENDORS.map((v) => v.name),
      ...parts.map((p) => p.vendor?.trim()).filter((v): v is string => !!v),
    ]),
  ];
  return (
    <datalist id={id}>
      {names.map((n) => (
        <option key={n} value={n} />
      ))}
    </datalist>
  );
}
