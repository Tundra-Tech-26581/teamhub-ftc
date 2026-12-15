/**
 * Customize side menu (Tundra Tech customization, quick access; CUSTOMIZATIONS.md): each person picks which tabs show
 * in their own side menu and which are favorites. Works on touch screens, where the menu's hover star doesn't show.
 * Hiding is only for this person: the tab stays on for everyone, and in Search and the menu's "Hidden" fold.
 */
import { Star } from 'lucide-react';
import { Button, Dialog, Switch, cn } from '@teamhub/ui';
import { useSession } from '@teamhub/sdk';
import { nav } from '../../generated/nav';
import {
  favoritesOf,
  menuHiddenOf,
  quickPages,
  type QuickPage,
} from './quick';
import { useSaveHomePrefs, useSetMenuHidden, useToggleFavorite } from './quickSave';

const CATEGORY_LABEL: Record<string, string> = {
  team: 'Team',
  engineering: 'Engineering',
  competition: 'Competition',
  outreach: 'Outreach & Business',
};

export default function MenuDialog({ onClose }: { onClose: () => void }) {
  const { me } = useSession();
  const save = useSaveHomePrefs();
  const setHidden = useSetMenuHidden();
  const toggleFav = useToggleFavorite();
  const pages = new Map(quickPages(me).map((p) => [p.id, p]));
  const hidden = new Set(menuHiddenOf(me));
  const favs = new Set(favoritesOf(me));
  const sections = nav
    .map((s) => ({
      title: CATEGORY_LABEL[s.category] ?? s.category,
      items: s.items.map((id) => pages.get(id)).filter((p): p is QuickPage => !!p),
    }))
    .filter((s) => s.items.length);
  const tabIds = sections.flatMap((s) => s.items.map((p) => p.id));

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Customize side menu"
      description="Only changes your menu. Hidden tabs stay on for the team and are still in Search and under Hidden."
      footer={
        <>
          <Button onClick={() => void save((p) => ({ ...p, menuHidden: [] }))}>Show all</Button>
          <Button
            onClick={() => void save((p) => ({ ...p, menuHidden: tabIds.filter((id) => !favs.has(id)) }))}
          >
            Only favorites
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {sections.map((s) => (
          <section key={s.title}>
            <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-faint">{s.title}</h3>
            <ul className="divide-y divide-border rounded-md border border-border">
              {s.items.map((p) => {
                const Icon = p.icon;
                const fav = favs.has(p.id);
                return (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2" data-menu-row={p.id}>
                    <Icon
                      className={cn('size-[17px] shrink-0', hidden.has(p.id) ? 'text-faint' : 'text-muted')}
                    />
                    <span className={cn('min-w-0 flex-1 truncate text-sm', hidden.has(p.id) && 'text-faint')}>
                      {p.name}
                    </span>
                    <button
                      type="button"
                      aria-pressed={fav}
                      aria-label={fav ? `Remove ${p.name} from favorites` : `Add ${p.name} to favorites`}
                      onClick={() => toggleFav(p.id, p.name, !fav)}
                      className="grid size-9 place-items-center rounded-md text-faint hover:bg-bg-subtle hover:text-accent"
                    >
                      <Star className={cn('size-4', fav && 'fill-current text-accent')} />
                    </button>
                    <Switch
                      checked={!hidden.has(p.id)}
                      onChange={(on) => setHidden(p.id, !on)}
                      label={<span className="sr-only">Show {p.name} in my menu</span>}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
