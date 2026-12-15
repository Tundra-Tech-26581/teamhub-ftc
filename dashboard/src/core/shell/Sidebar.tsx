import { lazy, Suspense, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { Check, ChevronsUpDown, Compass, ExternalLink, Home as HomeIcon, Link2, LogOut, Maximize, QrCode, SlidersHorizontal, MessagesSquare, Monitor, Moon, Search, Settings, Shield, Sun, User, Users } from 'lucide-react';
import { Avatar, Kbd, Menu, ModKey, SidebarItem, SidebarSection, TeamDot, cn, useMediaQuery, safeHref } from '@teamhub/ui';
import { Slot, canWith, isMultiTeam, runtime, setTeamScope, useCan, useToolLink, useMe, useSession, useSignedUrls, useSupabase, useTeamScope, useAllTeamsLabel, useViewableTeams, type LoadedModule } from '@teamhub/sdk';
import { nav } from '../../generated/nav';
import { useAvailableUpdate } from './updates';
import { ProgramLogo, TeamLogo } from '../auth/AuthLayout';
import { NotificationsButton } from './Notifications';
import { useTheme } from './theme';
import { openTour } from './tourState';
// Tundra Tech customization (quick access): favorites. See dashboard/src/core/home/quick.tsx.
import { FavoriteMark, FavoriteStar, SidebarFavorites, menuHiddenOf } from '../home/quick';
const MenuDialog = lazy(() => import('../home/MenuDialog'));
// Tundra Tech customization: printable QR sign for the open page (stations in the shop).
const PageQr = lazy(() => import('./PageQr'));
// Tundra Tech customization: full screen where TeamHub can't be installed as an app (Fire tablets).
import { canFullscreen, setAutoFullscreen, toggleFullscreen, useFullscreenState } from './fullscreen';

const CATEGORY_LABEL: Record<string, string> = { team: 'Team', engineering: 'Engineering', competition: 'Competition', outreach: 'Outreach & Business' };

function ModuleItem({ m, onNavigate }: { m: LoadedModule; onNavigate: () => void }) {
  const count = m.client.useBadge?.();
  const Icon = m.client.icon;
  return (
    <div className="group relative">
      <SidebarItem
        as={NavLink}
        to={`/${m.manifest.id}`}
        icon={<Icon />}
        label={
          <>
            {m.manifest.name}
            <FavoriteMark id={m.manifest.id} />
            {/* Tundra Tech customization: things a tab shows beside each menu item, like who's there right now. */}
            <Slot name="core.sidebar.item" props={{ moduleId: m.manifest.id }} />
          </>
        }
        count={count}
        onClick={onNavigate}
        className={({ isActive }: { isActive: boolean }) =>
          cn('flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13.5px] transition-colors', isActive ? 'bg-accent-soft font-medium text-fg [&_svg]:text-accent' : 'text-fg/85 hover:bg-bg-subtle')
        }
      />
      <FavoriteStar id={m.manifest.id} name={m.manifest.name} />
    </div>
  );
}

export function Sidebar({ onNavigate, onSearch }: { onNavigate: () => void; onSearch: () => void }) {
  const loc = useLocation();
  const { me } = useSession();
  const modules = runtime().modules;
  const byId = new Map(modules.filter((m) => !m.manifest.viewPerm || canWith(me, m.manifest.viewPerm)).map((m) => [m.manifest.id, m]));
  const wide = useMediaQuery('(min-width: 1024px)');
  const update = useAvailableUpdate();
  const canApprove = useCan('people.approve_members');
  const chat = useToolLink('team_chat');
  const pendingCount = usePendingCount(canApprove);
  // Tundra Tech customization (quick access): tabs this person hid from their menu go in a closed "Hidden" fold.
  const hidden = new Set(menuHiddenOf(me));
  const hiddenMods = nav.flatMap((s) => s.items).filter((id) => hidden.has(id)).map((id) => byId.get(id)).filter((m): m is LoadedModule => !!m);
  const [editMenu, setEditMenu] = useState(false);

  return (
    <nav aria-label="Main" className="flex h-full min-h-0 flex-col">
      <div className="px-3 pb-2 pt-3">
        <TeamSwitcher />
      </div>
      <div className="px-3 pb-1">
        <button
          type="button"
          onClick={onSearch}
          className="flex h-8 w-full items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-[13px] text-faint shadow-sm hover:text-muted"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">Search…</span>
          <Kbd>
            <ModKey />K
          </Kbd>
        </button>
      </div>
      <div className="min-h-0 flex-1 relative overflow-y-auto pb-3">
        <SidebarSection collapsible={false}>
          <SidebarItem as={NavLink} to="/" end icon={<HomeIcon />} label="Home" active={loc.pathname === '/'} onClick={onNavigate} />
        </SidebarSection>
        <SidebarFavorites onNavigate={onNavigate} extra={(id) => <Slot name="core.sidebar.item" props={{ moduleId: id }} />} />
        {nav.filter((section) => section.items.some((id) => byId.has(id) && !hidden.has(id))).map((section) => (
          <SidebarSection key={section.category} title={CATEGORY_LABEL[section.category]}>
            {section.items.map((id) => {
              const m = hidden.has(id) ? undefined : byId.get(id);
              return m ? <ModuleItem key={id} m={m} onNavigate={onNavigate} /> : null;
            })}
          </SidebarSection>
        ))}
        <SidebarSection title="Program" collapsible={false}>
          <div className="group relative">
            <SidebarItem as={NavLink} to="/people" icon={<Users />} label={<>People<FavoriteMark id="people" /></>} count={pendingCount || undefined} active={loc.pathname.startsWith('/people')} onClick={onNavigate} />
            <FavoriteStar id="people" name="People" />
          </div>
          <div className="group relative">
            <SidebarItem as={NavLink} to="/links" icon={<Link2 />} label={<>Links<FavoriteMark id="links" /></>} active={loc.pathname.startsWith('/links')} onClick={onNavigate} />
            <FavoriteStar id="links" name="Links" />
          </div>
          {me?.isAdmin && <SidebarItem as={NavLink} to="/admin" icon={<Shield />} label="Admin" dot={!!update} title={update ? `TeamHub ${update.version} is available` : undefined} active={loc.pathname.startsWith('/admin')} onClick={onNavigate} />}
        </SidebarSection>
        {hiddenMods.length > 0 && (
          <SidebarSection title={`Hidden (${hiddenMods.length})`} defaultOpen={false}>
            {hiddenMods.map((m) => (
              <ModuleItem key={m.manifest.id} m={m} onNavigate={onNavigate} />
            ))}
          </SidebarSection>
        )}
        <div className="px-2 pt-1">
          <SidebarItem icon={<SlidersHorizontal />} label="Customize menu" onClick={() => setEditMenu(true)} />
        </div>
        {editMenu && (
          <Suspense fallback={null}>
            <MenuDialog onClose={() => setEditMenu(false)} />
          </Suspense>
        )}
      </div>
      <div className="space-y-1 border-t border-border p-2">
        {/* Tundra Tech customization: things a tab keeps at the bottom of the menu, like who's online and your status. */}
        <Slot name="core.sidebar.footer" props={{ onNavigate }} />
        {chat && (
          <a
            href={safeHref(chat.url)}
            target="_blank"
            rel="noreferrer noopener"
            className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] text-fg/85 hover:bg-bg-subtle"
            title="Discussion happens in your team's chat: TeamHub has no chat by design."
          >
            <MessagesSquare className="size-[17px]" />
            <span className="flex-1 truncate">{chat.label}</span>
            <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
        <div className="flex items-center gap-1">
          <UserMenu />
          {wide && <NotificationsButton />}
        </div>
      </div>
    </nav>
  );
}

function TeamSwitcher() {
  const c = runtime().config;
  const scope = useTeamScope();
  const multi = isMultiTeam();
  // Only teams this person can see items for: picking any other team would just look empty.
  const teams = useViewableTeams();
  const allLabel = useAllTeamsLabel();
  const stale = multi && scope !== null && !teams.some((t) => t.id === scope);
  useEffect(() => {
    if (stale) setTeamScope(null);
  }, [stale]);
  const current = c.teams.find((t) => t.id === scope) ?? (multi && teams.length === 1 ? teams[0] : undefined);
  const header = (
    <span className="flex min-w-0 items-center gap-2.5">
      {current ? <TeamLogo teamId={current.id} size={30} /> : <ProgramLogo size={30} />}
      <span className="min-w-0 text-left">
        <span className="block truncate text-[13.5px] font-semibold leading-tight">{current?.name ?? c.program.name}</span>
        <span className="block truncate text-[11.5px] text-muted">{current ? (current.number ? `#${current.number}` : 'Team') : multi ? allLabel : c.teams[0]?.number ? `#${c.teams[0].number}` : ''}</span>
      </span>
    </span>
  );
  if (!multi || teams.length < 2) return <div className="flex h-11 items-center px-1">{header}</div>;
  return (
    <Menu
      align="start"
      label="Show items for"
      trigger={
        <button type="button" className="flex h-11 w-full items-center justify-between gap-2 rounded-md px-1 hover:bg-bg-subtle" aria-label="Switch team">
          {header}
          <ChevronsUpDown className="size-4 shrink-0 text-muted" />
        </button>
      }
      items={[
        { label: allLabel, icon: scope === null ? <Check /> : <span />, onSelect: () => setTeamScope(null) },
        ...teams.map((t) => ({
          label: (
            <span className="flex items-center gap-2">
              <TeamDot color={t.color} /> {t.name}
            </span>
          ),
          icon: scope === t.id ? <Check /> : <span />,
          onSelect: () => setTeamScope(t.id),
        })),
      ]}
      footer={`Items for everyone in ${c.program.name} show for every team.`}
    />
  );
}

function UserMenu() {
  const me = useMe();
  const { signOut } = useSession();
  const nav = useNavigate();
  // Only this person's picture: the sidebar shouldn't wait for the whole People directory.
  const pic = useSignedUrls('avatars', [me.profile.avatar_path]);
  const avatar = me.profile.avatar_path ? pic.data?.get(me.profile.avatar_path) : null;
  const { pref, setPref } = useTheme();
  const fs = useFullscreenState();
  const [sign, setSign] = useState(false);
  return (
    <>
    <Menu
      align="start"
      trigger={
        <button type="button" className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 hover:bg-bg-subtle" aria-label="Account menu">
          <Avatar name={me.profile.display_name} src={avatar} size={26} />
          <span className="min-w-0 flex-1 truncate text-left text-[13px] font-medium">{me.profile.display_name}</span>
          <Settings className="size-4 shrink-0 text-muted" />
        </button>
      }
      items={[
        { label: 'My profile', icon: <User />, onSelect: () => nav('/me') },
        { label: 'Take the tour', icon: <Compass />, onSelect: openTour },
        { label: 'Light', icon: pref === 'light' ? <Check /> : <Sun />, onSelect: () => setPref('light'), separatorBefore: true },
        { label: 'Dark', icon: pref === 'dark' ? <Check /> : <Moon />, onSelect: () => setPref('dark') },
        { label: 'System', icon: pref === 'system' ? <Check /> : <Monitor />, onSelect: () => setPref('system') },
        canFullscreen() && { label: fs.full ? 'Leave full screen' : 'Full screen', icon: <Maximize />, onSelect: toggleFullscreen, separatorBefore: true },
        canFullscreen() && { label: 'Always full screen on this device', hint: 'Hides the browser bar after your first tap', icon: fs.auto ? <Check /> : <span />, onSelect: () => setAutoFullscreen(!fs.auto) },
        { label: 'QR sign for this page', hint: 'Print it for a station in the shop', icon: <QrCode />, onSelect: () => setSign(true), separatorBefore: true },
        { label: 'Sign out', icon: <LogOut />, onSelect: signOut, separatorBefore: true },
      ]}
      footer={`TeamHub ${runtime().config.version}`}
    />
    {sign && (
      <Suspense fallback={null}>
        <PageQr onClose={() => setSign(false)} />
      </Suspense>
    )}
    </>
  );
}

/** People waiting for approval (new sign-ups and team join requests), without loading the whole directory. */
function usePendingCount(enabled: boolean): number {
  const sb = useSupabase();
  const q = useQuery({
    queryKey: ['core', 'people-pending'],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const [p, m] = await Promise.all([sb.from('profiles').select('id').eq('status', 'pending'), sb.from('memberships').select('user_id').eq('status', 'pending')]);
      if (p.error) throw p.error;
      if (m.error) throw m.error;
      return new Set([...(p.data ?? []).map((x) => x.id as string), ...(m.data ?? []).map((x) => x.user_id as string)]).size;
    },
  });
  return enabled ? q.data ?? 0 : 0;
}
