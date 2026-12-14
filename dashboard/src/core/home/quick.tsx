/**
 * Quick access (Tundra Tech customization, CUSTOMIZATIONS.md): favorite pages (a star in the side menu, a Favorites
 * section at its top and a Home card), recently used pages (kept on this device) and this person's card settings.
 * This file is the small, always-loaded part; the Home cards are in QuickCards.tsx (loaded with Home).
 */
import { useEffect, useSyncExternalStore, type ComponentType } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { NavLink, useLocation } from 'react-router';
import { Link2, Star, Users } from 'lucide-react';
import { SidebarItem, SidebarSection, cn, toast } from '@teamhub/ui';
import {
  canWith,
  friendlyError,
  runtime,
  useSession,
  useSupabase,
  type HomePrefs,
  type Me,
  type QuickPrefs,
} from '@teamhub/sdk';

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

// ── Saving this person's preferences ────────────────────────────────────────

/** Reads the newest saved preferences, applies `change` and saves, so two devices (or Customize) never undo each other. */
export function useSaveHomePrefs() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const { me } = useSession();
  return async (change: (p: HomePrefs) => HomePrefs) => {
    if (!me) return;
    const key = ['core', 'me', me.id];
    // Show it straight away; the database catches up.
    qc.setQueryData<Me | null>(key, (m) =>
      m ? { ...m, profile: { ...m.profile, home_prefs: change(m.profile.home_prefs ?? {}) } } : m,
    );
    const { data, error: readError } = await sb
      .from('profiles')
      .select('home_prefs')
      .eq('id', me.id)
      .maybeSingle();
    const next = change(((data?.home_prefs as HomePrefs | null) ?? {}) as HomePrefs);
    const { error } = readError
      ? { error: readError }
      : await sb.from('profiles').update({ home_prefs: next }).eq('id', me.id);
    if (error) toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: key });
  };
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

export function useToggleFavorite() {
  const save = useSaveHomePrefs();
  return (id: string, name: string, on: boolean) => {
    void save((p) => {
      const now = p.favorites ?? favoritesOf(null);
      return { ...p, favorites: on ? [...now.filter((x) => x !== id), id] : now.filter((x) => x !== id) };
    });
    toast.success(on ? `${name} added to your favorites` : `${name} removed from your favorites`);
  };
}

/** Tabs this person hid from their side menu. They stay in Search, Favorites and the "Hidden" fold. */
export const menuHiddenOf = (me: Me | null): string[] => me?.profile.home_prefs?.menuHidden ?? [];

export function useSetMenuHidden() {
  const save = useSaveHomePrefs();
  return (id: string, hidden: boolean) =>
    save((p) => {
      const now = (p.menuHidden ?? []).filter((x) => x !== id);
      return { ...p, menuHidden: hidden ? [...now, id] : now };
    });
}

// ── Recently used pages (this device) ───────────────────────────────────────

export interface RecentVisit {
  id: string;
  at: number;
}
const RECENT_MAX = 20;
const recentKey = (uid: string) => `teamhub:recent:${uid}`;
const listeners = new Set<() => void>();
const cache = new Map<string, RecentVisit[]>();

export function readRecent(uid: string): RecentVisit[] {
  if (!cache.has(uid)) {
    let list: RecentVisit[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(recentKey(uid)) ?? '[]') as unknown;
      if (Array.isArray(raw))
        list = raw.filter(
          (v): v is RecentVisit => !!v && typeof v.id === 'string' && typeof v.at === 'number',
        );
    } catch {
      /* private browsing or a broken value: start empty */
    }
    cache.set(uid, list);
  }
  return cache.get(uid)!;
}

function writeRecent(uid: string, list: RecentVisit[]) {
  cache.set(uid, list);
  try {
    localStorage.setItem(recentKey(uid), JSON.stringify(list));
  } catch {
    /* storage full or blocked: the list still works until the page closes */
  }
  for (const l of listeners) l();
}

export function clearRecent(uid: string) {
  writeRecent(uid, []);
}

/** The recently used pages on this device, newest first, kept up to date. */
export function useRecent(uid: string): RecentVisit[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => readRecent(uid),
    () => readRecent(uid),
  );
}

/** Notes each page opened (Shell calls this once). Home and pages that aren't in the menu aren't counted. */
export function useTrackRecent() {
  const loc = useLocation();
  const { me } = useSession();
  const first = loc.pathname.split('/').filter(Boolean)[0] ?? '';
  useEffect(() => {
    if (!me || !first || !quickPages(me).some((p) => p.id === first)) return;
    const list = readRecent(me.id);
    if (list[0]?.id === first) return;
    writeRecent(
      me.id,
      [{ id: first, at: Date.now() }, ...list.filter((v) => v.id !== first)].slice(0, RECENT_MAX),
    );
  }, [first, me]);
}

// ── Side menu ───────────────────────────────────────────────────────────────

/** The star beside a menu item: shown on hover (and always, filled, for favorites). */
export function FavoriteStar({ id, name }: { id: string; name: string }) {
  const { me } = useSession();
  const toggle = useToggleFavorite();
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
        toggle(id, name, !on);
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
export function SidebarFavorites({ onNavigate }: { onNavigate: () => void }) {
  const { me } = useSession();
  const pages = new Map(quickPages(me).map((p) => [p.id, p]));
  const favs = favoritesOf(me)
    .map((id) => pages.get(id))
    .filter((p): p is QuickPage => !!p);
  if (quickOf(me).sidebar === false || !favs.length) return null;
  return (
    <SidebarSection title="Favorites" collapsible={false}>
      {favs.map((p) => (
        <FavoriteItem key={p.id} p={p} onNavigate={onNavigate} />
      ))}
    </SidebarSection>
  );
}

function FavoriteItem({ p, onNavigate }: { p: QuickPage; onNavigate: () => void }) {
  const count = p.useBadge?.();
  const Icon = p.icon;
  return (
    <div className="group relative">
      <SidebarItem
        as={NavLink}
        to={p.href}
        icon={<Icon />}
        label={p.name}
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
