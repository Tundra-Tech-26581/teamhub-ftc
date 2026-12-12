/**
 * Copy scouting from another event into this one: for days with two events and the same teams at both.
 * Copies keep who scouted them and their match names ("Q7 at Meet 1"); they count in averages and pick scores here,
 * but never mark this event's matches as scouted.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { Banner, Button, Checkbox, Dialog, Select, toast } from '@teamhub/ui';
import { friendlyError, useCan, useLocalStorage, useSeason, useSupabase } from '@teamhub/sdk';
import type { EventContext } from './event';

interface Summary {
  event_code: string;
  season: string;
  entries: number;
  pit: number;
  last_at: string;
  name: string | null;
}

function useOtherEvents(code: string | null) {
  const sb = useSupabase();
  const season = useSeason();
  const q = useQuery({
    queryKey: ['scouting', 'past-events'],
    queryFn: async () => ((await sb.rpc('sct_event_summary')).data ?? []) as Summary[],
  });
  return { ...q, data: (q.data ?? []).filter((e) => e.season === season && e.event_code.toUpperCase() !== code?.toUpperCase() && e.entries + e.pit > 0) };
}

export function CopyEntriesDialog({ ctx, from, onClose }: { ctx: EventContext; from?: string; onClose: () => void }) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const others = useOtherEvents(ctx.code);
  const [src, setSrc] = useState(from ?? '');
  const [pit, setPit] = useState(true);
  const [match, setMatch] = useState(true);
  // The new event's team list, when known (FTCScout or the paper schedule): copy only those teams.
  const known = ctx.teams.map((t) => t.number);
  const [onlyHere, setOnlyHere] = useState(known.length > 0);
  const [busy, setBusy] = useState(false);
  const source = others.data.find((e) => e.event_code === src) ?? others.data[0];
  const label = (e: Summary) => e.name ?? e.event_code;
  const copy = async () => {
    if (!source || !ctx.code) return;
    setBusy(true);
    const { data, error } = await sb.rpc('sct_copy_entries', {
      p_from: source.event_code,
      p_to: ctx.code,
      p_pit: pit,
      p_match: match,
      p_teams: onlyHere && known.length ? known : null,
    });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    const n = data as number;
    toast.success(n ? `Copied ${n} ${n === 1 ? 'entry' : 'entries'} from ${label(source)}` : 'Nothing new to copy: it’s all here already');
    qc.invalidateQueries({ queryKey: ['scouting'] });
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Copy scouting from another event"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={<Copy className="size-4" />} loading={busy} disabled={!source || (!pit && !match)} onClick={copy}>
            Copy to {ctx.name || ctx.code}
          </Button>
        </>
      }
    >
      {!others.isLoading && !others.data.length ? (
        <p className="text-[13.5px] text-muted">No other event this season has scouting yet.</p>
      ) : (
        <div className="space-y-4 text-[13.5px]">
          <label className="block space-y-1">
            <span className="font-medium">Copy from</span>
            <Select value={source?.event_code ?? ''} onChange={(e) => setSrc(e.target.value)} aria-label="Copy from">
              {others.data.map((e) => (
                <option key={e.event_code} value={e.event_code}>
                  {label(e)} · {e.entries} match, {e.pit} pit
                </option>
              ))}
            </Select>
          </label>
          <div className="space-y-2">
            <Checkbox checked={pit} onChange={setPit} label={`Pit interviews${source ? ` (${source.pit})` : ''}`} />
            <Checkbox checked={match} onChange={setMatch} label={`Match scouting${source ? ` (${source.entries})` : ''}`} />
            {known.length > 0 && <Checkbox checked={onlyHere} onChange={setOnlyHere} label={`Only teams at this event (${known.length})`} />}
          </div>
          <p className="text-[12.5px] text-muted">
            Copies keep who scouted them and are marked with the event they came from. They count in averages, highlights and
            pick scores here, but this event’s matches still need scouting. Copying again later brings over only what’s new.
          </p>
        </div>
      )}
    </Dialog>
  );
}

/** Offered once per event: another event was scouted in the last 12 hours and this one has nothing copied from it. */
export function CopySuggestion({ ctx, entries }: { ctx: EventContext; entries: { copied_from?: string | null }[] }) {
  const canScout = useCan('scouting.scout');
  const others = useOtherEvents(ctx.code);
  const [dismissed, setDismissed] = useLocalStorage<string[]>('teamhub-scouting-copy-dismissed', []);
  const [open, setOpen] = useState(false);
  const recent = others.data.find(
    (e) => Date.parse(e.last_at) > Date.now() - 12 * 3600_000 && !entries.some((x) => x.copied_from?.toUpperCase() === e.event_code.toUpperCase()),
  );
  if (!canScout || !ctx.code || !recent || dismissed.includes(`${ctx.code}:${recent.event_code}`)) return null;
  return (
    <>
      <Banner
        className="mb-4"
        title={`Scouted ${recent.name ?? recent.event_code} earlier today?`}
        action={
          <div className="flex gap-2">
            <Button size="sm" variant="primary" icon={<Copy className="size-4" />} onClick={() => setOpen(true)}>
              Copy it here
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDismissed([...dismissed, `${ctx.code}:${recent.event_code}`].slice(-20))}>
              Not now
            </Button>
          </div>
        }
      >
        Bring its {recent.pit} pit interviews and {recent.entries} match entries over, so averages and the pick list here start with what you already know.
      </Banner>
      {open && <CopyEntriesDialog ctx={ctx} from={recent.event_code} onClose={() => setOpen(false)} />}
    </>
  );
}
