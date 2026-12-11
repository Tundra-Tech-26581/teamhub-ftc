import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { EntityLink, getModule, makeRef, runtime, useSupabase, type Sb } from '@teamhub/sdk';

/**
 * Sharing items from other tabs (a battery, a part, a calendar event…) in chat.
 *
 * This uses only what every tab already gives TeamHub: its search (the same one as Ctrl+K) and its "entities" (how to
 * show one item as a title and a link). So Chat never imports another tab, and each chip is loaded with the reader's
 * own permissions: someone who can't see the item gets "Unavailable item".
 */
export interface HubResult {
  key: string;
  module: string;
  moduleName: string;
  icon: ComponentType<{ className?: string }>;
  id: string;
  title: string;
  subtitle?: string;
}

/** Search every enabled tab that offers search (except Chat itself), a few results each. */
export function useHubSearch(query: string | null): { results: HubResult[]; loading: boolean } {
  const sb = useSupabase();
  const [state, setState] = useState<{ q: string; results: HubResult[] }>({ q: '', results: [] });
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const q = (query ?? '').trim();
    if (q.length < 2) {
      setState({ q, results: [] });
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      const mods = runtime().modules.filter(
        (m) => m.client.search && m.manifest.id !== 'chat' && Object.keys(m.client.entities ?? {}).length,
      );
      const lists = await Promise.allSettled(
        mods.map(async (m) =>
          ((await m.client.search!(sb, q)) ?? []).slice(0, 3).map((r): HubResult => ({
            key: `${m.manifest.id}:${r.id}`,
            module: m.manifest.id,
            moduleName: m.manifest.name,
            icon: m.client.icon,
            id: String(r.id),
            title: r.title,
            subtitle: r.subtitle,
          })),
        ),
      );
      if (cancelled) return;
      setState({ q, results: lists.flatMap((l) => (l.status === 'fulfilled' ? l.value : [])).slice(0, 8) });
      setLoading(false);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sb, query]);
  return { results: state.results, loading };
}

/**
 * Which of a tab's item types a search result is: the first type that can load it. Search results only carry the
 * id, and most tabs have one type (Media has albums and photos).
 */
export async function resolveRef(sb: Sb, result: HubResult): Promise<string | null> {
  const entities = getModule(result.module)?.client.entities ?? {};
  for (const [type, def] of Object.entries(entities)) {
    try {
      if (await def.fetch(sb, result.id)) return makeRef(result.module, type, result.id);
    } catch {
      // try the next type
    }
  }
  return null;
}

/** Fills the `data-ref` placeholders in rendered message HTML with live item chips. */
export function useItemChips(html: string) {
  const container = useRef<HTMLDivElement>(null);
  const [targets, setTargets] = useState<{ el: Element; ref: string }[]>([]);
  useLayoutEffect(() => {
    const els = container.current ? [...container.current.querySelectorAll('[data-ref]')] : [];
    setTargets(els.map((el) => ({ el, ref: el.getAttribute('data-ref') ?? '' })));
  }, [html]);
  const chips = targets.map((t, i) =>
    createPortal(<EntityLink refStr={t.ref} className="my-0.5" />, t.el, `${t.ref}-${i}`),
  );
  return { container, chips };
}
