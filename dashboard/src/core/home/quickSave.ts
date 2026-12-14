/**
 * Saving quick-access preferences (Tundra Tech customization, CUSTOMIZATIONS.md): favorites, the side menu's hidden
 * tabs and the Home cards' settings. Kept out of quick.tsx so the always-loaded side menu stays small.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from '@teamhub/ui';
import { friendlyError, useSession, useSupabase, type HomePrefs, type Me } from '@teamhub/sdk';
import { favoritesOf } from './quick';

interface Ctx {
  sb: ReturnType<typeof useSupabase>;
  qc: QueryClient;
  me: Me | null;
}

/** Reads the newest saved preferences, applies `change` and saves, so two devices (or Customize) never undo each other. */
export async function saveHomePrefs({ sb, qc, me }: Ctx, change: (p: HomePrefs) => HomePrefs) {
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
}

export function useSaveHomePrefs() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const { me } = useSession();
  return (change: (p: HomePrefs) => HomePrefs) => saveHomePrefs({ sb, qc, me }, change);
}

export function toggleFavorite(ctx: Ctx, id: string, name: string, on: boolean) {
  void saveHomePrefs(ctx, (p) => {
    const now = p.favorites ?? favoritesOf(null);
    return { ...p, favorites: on ? [...now.filter((x) => x !== id), id] : now.filter((x) => x !== id) };
  });
  toast.success(on ? `${name} added to your favorites` : `${name} removed from your favorites`);
}

export function useToggleFavorite() {
  const sb = useSupabase();
  const qc = useQueryClient();
  const { me } = useSession();
  return (id: string, name: string, on: boolean) => toggleFavorite({ sb, qc, me }, id, name, on);
}

export function useSetMenuHidden() {
  const save = useSaveHomePrefs();
  return (id: string, hidden: boolean) =>
    save((p) => {
      const now = (p.menuHidden ?? []).filter((x) => x !== id);
      return { ...p, menuHidden: hidden ? [...now, id] : now };
    });
}
