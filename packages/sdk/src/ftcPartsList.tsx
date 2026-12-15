/**
 * The "Common parts" list shown under a name box while typing (Tundra Tech customization, CUSTOMIZATIONS.md): picking
 * one fills in the details. Used by Parts Inventory and Purchase Requests through '@teamhub/sdk/ftc-parts'.
 */
import { Sparkles } from 'lucide-react';
import { searchCatalog, type CatalogPart } from './ftcParts';

export * from './ftcParts';

export function CommonParts({
  query,
  onPick,
  skip = [],
}: {
  query: string;
  onPick: (p: CatalogPart) => void;
  skip?: string[];
}) {
  const parts = searchCatalog(query, 6).filter((c) => !skip.includes(c.sku));
  if (!parts.length) return null;
  return (
    <>
      <p className="bg-bg-subtle px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
        Common parts: fills in the details
      </p>
      {parts.map((c) => (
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
  );
}

/** True when CommonParts would show something for this text (so a caller can skip its frame). */
export const hasCommonParts = (query: string) => searchCatalog(query, 1).length > 0;
