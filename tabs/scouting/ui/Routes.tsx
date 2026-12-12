import { useState } from 'react';
import { CircleHelp, ScanSearch } from 'lucide-react';
import { Banner, Button, EmptyState, Segmented, Spinner } from '@teamhub/ui';
import { ModuleHeader, ModulePurpose, useCan, useLocalStorage, useSeason } from '@teamhub/sdk';
import { EventPicker } from './EventPicker';
import { useEventContext } from './event';
import { EventView, LiveBadge } from './EventView';
import { Forms } from './Forms';
import { ScoutingGuide } from './Guide';
import { Insights, TeamProfile } from './Insights';
import { CopySuggestion } from './CopyEntries';
import { NextMatch } from './NextMatch';
import { PickList } from './PickList';
import { Scout } from './Scout';
import { TeamChecklist } from './Checklist';
import { useScoutingStats, useTemplates } from './stats';

type Tab = 'event' | 'teams' | 'scout' | 'insights' | 'picklist' | 'forms';

export default function ScoutingRoutes() {
  const season = useSeason();
  const canForms = useCan('scouting.manage_template');
  const [tab, setTab] = useLocalStorage<Tab>('teamhub-scouting-tab', 'event');
  const [event, setEvent] = useLocalStorage<string>('teamhub-scouting-event', '');
  const [team, setTeam] = useState<number | null>(null);
  const [compare, setCompare] = useState<number[]>([]);
  const [target, setTarget] = useState<{ kind: 'pit' | 'match'; team: number; match?: string; n: number } | null>(null);
  const [guide, setGuide] = useState(false);
  // The welcome banner shows until someone opens the guide or dismisses it (remembered per browser).
  const [guideSeen, setGuideSeen] = useLocalStorage('teamhub-scouting-guide-seen', false);
  const openGuide = () => (setGuide(true), setGuideSeen(true));
  const templates = useTemplates(season);
  const ctx = useEventContext(event || null);
  const stats = useScoutingStats(ctx, templates.data ?? []);
  return (
    <div>
      <ModuleHeader
        moduleId="scouting"
        actions={
          <Button variant="ghost" icon={<CircleHelp className="size-4" />} onClick={openGuide}>
            How it works
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <EventPicker value={event} name={ctx.name} onChange={setEvent} />
          <Segmented
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'event', label: 'Event' },
              { value: 'teams', label: 'Teams' },
              { value: 'scout', label: 'Scout' },
              { value: 'insights', label: 'Insights' },
              { value: 'picklist', label: 'Pick list' },
              ...(canForms ? [{ value: 'forms' as Tab, label: 'Forms' }] : []),
            ]}
          />
          {event && tab !== 'event' && <LiveBadge ctx={ctx} />}
        </div>
      </ModuleHeader>
      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
        {!guideSeen && (
          <Banner
            className="mb-4"
            title="New to scouting? It takes a minute to learn."
            action={
              <div className="flex gap-2">
                <Button size="sm" variant="primary" onClick={openGuide}>
                  Show me how
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setGuideSeen(true)}>
                  Dismiss
                </Button>
              </div>
            }
          >
            Pick your station, watch one robot, tap as it happens, Submit. The guide covers match scouts, the scouting lead and pit scouts.
          </Banner>
        )}
        {tab === 'forms' ? (
          <Forms templates={templates.data ?? []} season={season} />
        ) : !event ? (
          <EmptyState icon={<ScanSearch />} title="Choose the competition" body={<>Pick your event above: teams, rankings, matches and awards load automatically.<ModulePurpose moduleId="scouting" compact className="mt-3 text-left" /></>} />
        ) : ctx.loading || templates.isLoading ? (
          <Spinner />
        ) : (
          <>
            {ctx.source === 'none' && <Banner tone="warning" className="mb-4" title={`“${event}” isn't on FTCScout`}>Check the event code, or add the event and its team list with “It's not on FTCScout”.</Banner>}
            <NextMatch ctx={ctx} />
            <CopySuggestion ctx={ctx} entries={stats.entries} />
            {tab === 'event' && <EventView ctx={ctx} stats={stats} onTeam={setTeam} />}
            {tab === 'teams' && <TeamChecklist ctx={ctx} stats={stats} onTeam={setTeam} onScout={(kind, n, match) => (setTarget({ kind, team: n, match, n: Date.now() }), setTab('scout'))} />}
            {tab === 'scout' && <Scout key={target?.n} initial={target} ctx={ctx} stats={stats} templates={templates.data ?? []} canForms={canForms} goForms={() => setTab('forms')} />}
            {tab === 'insights' && <Insights ctx={ctx} stats={stats} onTeam={setTeam} compare={compare} setCompare={setCompare} />}
            {tab === 'picklist' && <PickList ctx={ctx} stats={stats} onTeam={setTeam} />}
          </>
        )}
      </div>
      {guide && <ScoutingGuide canForms={canForms} onClose={() => setGuide(false)} />}
      {team != null && <TeamProfile n={team} ctx={ctx} stats={stats} templates={templates.data ?? []} onClose={() => setTeam(null)} />}
    </div>
  );
}
