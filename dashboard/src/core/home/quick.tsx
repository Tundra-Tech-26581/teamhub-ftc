/**
 * Quick access (Tundra Tech customization, CUSTOMIZATIONS.md): favorite pages (a star in the side menu, a Favorites
 * section at its top and a Home card), recently used pages (kept on this device) and this person's card settings.
 * This file is the small, always-loaded part; saving is in quickSave.ts and the Home cards in QuickCards.tsx (both
 * loaded when needed).
 */
import { useEffect, type ComponentType, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { NavLink, useLocation } from 'react-router';
import { Link2, Star, Users } from 'lucide-react';
import { SidebarItem, SidebarSection, cn } from '@teamhub/ui';
import { canWith, runtime, useSession, useSupabase, type Me, type QuickPrefs } from '@teamhub/sdk';

// ── Pages that can be favorites ─────────────────────────────────────────────

export interface QuickPage {
  id: string;
  name: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  /** The tab's own badge (unread, waiting…), if it has one. */
  useBadge?: () => number | undefined;
}

/** Every page this person can open from the menu: the tabs, then People and Links. */
export function quickPages(me: Me | null): QuickPage[] {
  const tabs = runtime()
    .modules.filter((m) => !m.manifest.viewPerm || canWith(me, m.manifest.viewPerm))
    .map((m) => ({
      id: m.manifest.id,
      name: m.manifest.name,
      href: `/${m.manifest.id}`,
      icon: m.client.icon,
      useBadge: m.client.useBadge,
    }));
  return [
    ...tabs,
    { id: 'people', name: 'People', href: '/people', icon: Users },
    { id: 'links', name: 'Links', href: '/links', icon: Link2 },
  ];
}

export const quickOf = (me: Me | null): QuickPrefs => me?.profile.home_prefs?.quick ?? {};
/**
 * Favorites everyone starts with, until they pick their own (picking none counts as picking). Tabs that are turned
 * off are skipped. The team chose these in December 2026.
 */
export const DEFAULT_FAVORITES = ['chat', 'driver-practice', 'code-hub', 'scouting', 'attendance'];

export const favoritesOf = (me: Me | null): string[] => {
  const own = me?.profile.home_prefs?.favorites;
  if (own) return own;
  const enabled = new Set(runtime().modules.map((m) => m.manifest.id));
  return DEFAULT_FAVORITES.filter((id) => enabled.has(id));
};

/** Tabs this person hid from their side menu. They stay in Search, Favorites and the "Hidden" fold. */
export const menuHiddenOf = (me: Me | null): string[] => me?.profile.home_prefs?.menuHidden ?? [];

// ── Recently used pages (this device) ───────────────────────────────────────

/** Notes each page opened (Shell calls this once). The list itself is in recent.ts, loaded after the first page. */
export function useTrackRecent() {
  const loc = useLocation();
  const { me } = useSession();
  const first = loc.pathname.split('/').filter(Boolean)[0] ?? '';
  useEffect(() => {
    if (!me || !first || !quickPages(me).some((p) => p.id === first)) return;
    void import('./recent').then((r) => r.noteVisit(me.id, first));
  }, [first, me]);
}

// ── Side menu ───────────────────────────────────────────────────────────────

/** The star beside a menu item: shown on hover (and always, filled, for favorites). */
export function FavoriteStar({ id, name }: { id: string; name: string }) {
  const { me } = useSession();
  const sb = useSupabase();
  const qc = useQueryClient();
  const on = favoritesOf(me).includes(id);
  return (
    <button
      type="button"
      aria-label={on ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
      aria-pressed={on}
      title={on ? 'Remove from favorites' : 'Add to favorites (shows on Home)'}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        // The saving code loads on first use, keeping it out of the always-loaded side menu.
        void import('./quickSave').then((m) => m.toggleFavorite({ sb, qc, me }, id, name, !on));
      }}
      className={cn(
        'absolute right-1 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md bg-bg/90 text-faint transition-opacity hover:text-accent focus-visible:opacity-100',
        'opacity-0 group-hover:opacity-100 [@media(hover:none)]:hidden',
      )}
    >
      <Star className={cn('size-3.5', on && 'fill-current text-accent')} />
    </button>
  );
}

/** A favorite's small star after its name in the menu, so you can tell at a glance. */
export function FavoriteMark({ id }: { id: string }) {
  const { me } = useSession();
  return favoritesOf(me).includes(id) ? (
    <Star aria-label="Favorite" className="ml-1 inline size-3 fill-current align-[-1px] text-accent/70" />
  ) : null;
}

/** Favorites at the top of the side menu (unless turned off on the Favorites card). */
/** `extra`: what the menu shows beside each favorite (like who's there now); passed in by the menu, which has it loaded. */
export function SidebarFavorites({
  onNavigate,
  extra,
}: {
  onNavigate: () => void;
  extra?: (id: string) => ReactNode;
}) {
  const { me } = useSession();
  const pages = new Map(quickPages(me).map((p) => [p.id, p]));
  const favs = favoritesOf(me)
    .map((id) => pages.get(id))
    .filter((p): p is QuickPage => !!p);
  if (quickOf(me).sidebar === false || !favs.length) return null;
  return (
    <SidebarSection title="Favorites" collapsible={false}>
      {favs.map((p) => (
        <FavoriteItem key={p.id} p={p} onNavigate={onNavigate} extra={extra?.(p.id)} />
      ))}
    </SidebarSection>
  );
}

function FavoriteItem({ p, onNavigate, extra }: { p: QuickPage; onNavigate: () => void; extra?: ReactNode }) {
  const count = p.useBadge?.();
  const Icon = p.icon;
  return (
    <div className="group relative">
      <SidebarItem
        as={NavLink}
        to={p.href}
        icon={<Icon />}
        label={
          <>
            {p.name}
            {extra}
          </>
        }
        count={count}
        onClick={onNavigate}
        className={({ isActive }: { isActive: boolean }) =>
          cn(
            'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13.5px] transition-colors',
            isActive
              ? 'bg-accent-soft font-medium text-fg [&_svg]:text-accent'
              : 'text-fg/85 hover:bg-bg-subtle',
          )
        }
      />
      <FavoriteStar id={p.id} name={p.name} />
    </div>
  );
}
