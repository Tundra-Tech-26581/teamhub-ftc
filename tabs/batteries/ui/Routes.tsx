import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { ArrowLeftRight, BatteryCharging, Bot, CheckSquare, ChevronDown, ChevronUp, CircleHelp, Eye, EyeOff, LayoutGrid, Rows3, Gauge, MoreHorizontal, PlugZap, Plus, Printer, QrCode, StickyNote, Zap } from 'lucide-react';
import { BareButton,
  Banner,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Menu,
  QRCode,
  RelativeTime,
  Sparkline,
  Spinner,
  StatusPill,
  Switch,
  useMediaQuery,
  Textarea,
  toast,
  useConfirm,
  validateRequired,
} from '@teamhub/ui';
import { ScopeVisibility, canWith, friendlyError, ModuleHeader, ModulePurpose, TeamBadge, TeamScopePicker, useCan, useLocalStorage, useMe, useSupabase, useTeamScope } from '@teamhub/sdk';
import { BatteryGuide } from './Guide';
import { batteryStatus, STATE_LABEL, useBatLogs, useBatSettings, useBatteries, type Battery, type BatLog, type BatState } from './data';

export default function BatteriesRoutes() {
  const batteries = useBatteries();
  const logs = useBatLogs();
  const s = useBatSettings();
  const scope = useTeamScope();
  const canManage = useCan('batteries.manage');
  const canLogAny = useCan('batteries.log');
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  // A scanned battery label opens /batteries?b=<id>: that card is scrolled to and highlighted.
  const focusId = params.get('b');
  const [showRetired, setShowRetired] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Battery | null>(null);
  const [labels, setLabels] = useState(false);
  const [guide, setGuide] = useState(false);
  // The welcome banner shows until someone opens the guide or dismisses it (remembered per browser).
  const [guideSeen, setGuideSeen] = useLocalStorage('teamhub-batteries-guide-seen', false);
  const openGuide = () => (setGuide(true), setGuideSeen(true));
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Keyboard shortcuts act on one battery at a time: the one last hovered or focused.
  const [activeId, setActiveId] = useState<string | null>(null);
  // Swap dialog: undefined = closed, a battery = swap that one out, null = opened from the header.
  const [swapOut, setSwapOut] = useState<Battery | null | undefined>(undefined);
  const list = (batteries.data ?? []).filter((b) => (!scope || !b.team_id || b.team_id === scope) && (showRetired || !b.retired));
  const order = { in_robot: 0, needs_charge: 1, weak: 2, unknown: 3, charging: 4, charged: 5, retired: 6 };
  const rows = list.map((b) => ({ b, st: batteryStatus(b, logs.data ?? [], s) })).sort((x, y) => order[x.st.state] - order[y.st.state] || x.b.label.localeCompare(y.b.label));
  const loggable = rows.filter((r) => !r.b.retired && canWith(me, 'batteries.log', r.b.team_id));
  const needing = loggable.filter((r) => r.st.state === 'needs_charge' || r.st.state === 'unknown');
  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const stopSelecting = () => (setSelecting(false), setSelected(new Set()));
  /** Logs the same thing for every selected battery in one insert, with an Undo that removes exactly those rows. */
  const bulkLog = async (kind: 'charged' | 'used' | 'charging', ids: string[] = [...selected]) => {
    if (!ids.length) return;
    const { data, error } = await sb.from('bat_logs').insert(ids.map((battery_id) => ({ battery_id, kind, by: me.id }))).select('id');
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['batteries'] });
    stopSelecting();
    const added = (data ?? []).map((r: { id: number }) => r.id);
    const done = { charged: 'marked charged', used: 'marked used', charging: 'put on the charger' }[kind];
    const one = ids.length === 1 ? rows.find((r) => r.b.id === ids[0])?.b.label : null;
    toast.success(`${one ?? `${ids.length} batteries`} ${done}`, {
      label: 'Undo',
      onClick: async () => {
        const res = await sb.from('bat_logs').delete().in('id', added);
        if (res.error) return toast.error(friendlyError(res.error));
        qc.invalidateQueries({ queryKey: ['batteries'] });
      },
    });
  };
  /**
   * Into robot: the battery already in the robot (same team) is logged as used and this one as in the robot, in one
   * insert with one Undo. A battery without a team counts as the current team's. The swap dialog names the battery
   * coming out instead.
   */
  const intoRobot = async (b: Battery, outgoing?: Battery | null) => {
    const out =
      outgoing !== undefined
        ? rows.filter((r) => r.b.id === outgoing?.id)
        : rows.filter((r) => r.st.state === 'in_robot' && r.b.id !== b.id && (r.b.team_id ?? scope) === (b.team_id ?? scope) && canWith(me, 'batteries.log', r.b.team_id));
    const { data, error } = await sb
      .from('bat_logs')
      .insert([...out.map((r) => ({ battery_id: r.b.id, kind: 'used', by: me.id })), { battery_id: b.id, kind: 'in_robot', by: me.id }])
      .select('id');
    if (error) return toast.error(friendlyError(error));
    qc.invalidateQueries({ queryKey: ['batteries'] });
    const added = (data ?? []).map((r: { id: number }) => r.id);
    toast.success(out.length ? `${b.label} in robot, ${out.map((r) => r.b.label).join(', ')} marked used` : `${b.label} in robot`, {
      label: 'Undo',
      onClick: async () => {
        const res = await sb.from('bat_logs').delete().in('id', added);
        if (res.error) return toast.error(friendlyError(res.error));
        qc.invalidateQueries({ queryKey: ['batteries'] });
      },
    });
  };
  // Compact one-line cards by default on phones; anyone can switch (remembered per browser).
  const narrow = useMediaQuery('(max-width: 639px)');
  const [density, setDensity] = useLocalStorage<'auto' | 'compact' | 'detailed'>('teamhub-batteries-density', 'auto');
  const compact = density === 'auto' ? narrow : density === 'compact';
  const [dragOver, setDragOver] = useState<ColId | null>(null);
  // Newest "put on charger" time per battery (logs arrive newest first).
  const chargingSince = new Map<string, string>();
  for (const l of logs.data ?? []) if (l.kind === 'charging' && !chargingSince.has(l.battery_id)) chargingSince.set(l.battery_id, l.at);
  const columns = COLUMNS.filter((c) => c.id !== 'retired' || showRetired).map((c) => {
    const list = rows.filter((r) => c.states.includes(r.st.state));
    // On charger: longest on the charger first. Everywhere else: highest voltage first.
    if (c.id === 'charging') list.sort((x, y) => (chargingSince.get(x.b.id) ?? '').localeCompare(chargingSince.get(y.b.id) ?? ''));
    else list.sort((x, y) => (y.st.voltage ?? -1) - (x.st.voltage ?? -1) || x.b.label.localeCompare(y.b.label));
    return { ...c, list };
  });
  /** Dropping a card on a column logs the step that puts it there. */
  const dropTo = (col: ColId, id: string) => {
    const r = loggable.find((x) => x.b.id === id);
    if (!r || COLUMNS.find((c) => c.id === col)?.states.includes(r.st.state)) return;
    if (col === 'robot') return void intoRobot(r.b);
    if (col === 'needs') return void bulkLog('used', [id]);
    if (col === 'charging' || col === 'charged') return void bulkLog(col, [id]);
  };
  return (
    <div>
      <ModuleHeader
        moduleId="batteries"
        actions={
          <>
            {canLogAny && loggable.length > 0 && !selecting && (
              <Button icon={<ArrowLeftRight className="size-4" />} onClick={() => setSwapOut(null)}>
                Swap battery
              </Button>
            )}
            {canLogAny && loggable.length > 1 && !selecting && (
              <Button icon={<CheckSquare className="size-4" />} onClick={() => setSelecting(true)}>
                Select
              </Button>
            )}
            <Button variant="ghost" icon={<CircleHelp className="size-4" />} onClick={openGuide} className="max-sm:hidden">
              How it works
            </Button>
            <Menu
              trigger={
                <IconButton label="More options">
                  <MoreHorizontal className="size-4" />
                </IconButton>
              }
              items={[
                compact
                  ? { label: 'Detailed cards', icon: <LayoutGrid className="size-4" />, onSelect: () => setDensity('detailed') }
                  : { label: 'Compact cards', icon: <Rows3 className="size-4" />, onSelect: () => setDensity('compact') },
                { label: 'How it works', icon: <CircleHelp className="size-4" />, onSelect: openGuide },
                ...(rows.length ? [{ label: 'Print QR labels', icon: <QrCode className="size-4" />, onSelect: () => setLabels(true) }] : []),
                showRetired
                  ? { label: 'Hide retired', icon: <EyeOff className="size-4" />, onSelect: () => setShowRetired(false) }
                  : { label: 'Show retired', icon: <Eye className="size-4" />, onSelect: () => setShowRetired(true) },
              ]}
            />
            {canManage && (
              <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>
                Add battery
              </Button>
            )}
          </>
        }
      />
      <div className="mx-auto max-w-[100rem] px-4 py-5 sm:px-6">
        {!guideSeen && canLogAny && !batteries.isLoading && (
          <Banner
            className="mb-4"
            title="New here? Batteries go around a simple loop."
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
            Needs charging, on the charger, charged, in the robot, used, and around again. A one-minute guide shows which button does what.
          </Banner>
        )}
        {batteries.isLoading ? (
          <Spinner />
        ) : !rows.length ? (
          <EmptyState icon={<BatteryCharging />} title="No batteries yet" body={<ModulePurpose moduleId="batteries" compact className="mt-2 text-left" />} action={canManage && <Button onClick={() => setAdding(true)}>Add your batteries</Button>} />
        ) : (
          <div className={`grid items-start gap-3 sm:grid-cols-2 ${showRetired ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
            {columns.map((col) => (
              <section
                key={col.id}
                aria-label={col.title}
                className={`min-w-0 rounded-xl bg-bg-subtle p-2 transition-shadow ${dragOver === col.id ? 'ring-2 ring-accent' : ''}`}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
                  e.preventDefault();
                  setDragOver(col.id);
                }}
                onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(null);
                  const id = e.dataTransfer.getData(DRAG_TYPE);
                  if (id) dropTo(col.id, id);
                }}
              >
                <h2 className="mb-2 flex items-center gap-2 px-1.5 pt-0.5 text-[13px] font-semibold">
                  <span className={`size-2 rounded-full ${col.dot}`} aria-hidden />
                  {col.title}
                  <span className="font-normal text-faint">{col.list.length}</span>
                </h2>
                <div className="space-y-2">
                  {!col.list.length && <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-[12px] text-faint max-sm:hidden">{col.empty}</p>}
                  {col.list.map(({ b, st }) => (
              <BatteryCard
                key={b.id}
                b={b}
                st={st}
                logs={(logs.data ?? []).filter((l) => l.battery_id === b.id)}
                onEdit={() => setEditing(b)}
                highlight={b.id === focusId}
                selecting={selecting}
                selected={selected.has(b.id)}
                onToggle={() => toggle(b.id)}
                onIntoRobot={() => intoRobot(b)}
                onSwap={() => setSwapOut(b)}
                active={activeId === b.id}
                onActive={(on) => setActiveId((cur) => (on ? b.id : cur === b.id ? null : cur))}
                compact={compact}
                chargingSince={chargingSince.get(b.id) ?? null}
                draggable={!narrow && !selecting && !b.retired && canWith(me, 'batteries.log', b.team_id)}
              />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {selecting && (
          <div className="sticky bottom-4 z-20 mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-raised px-3.5 py-2.5 shadow-md">
            <span className="mr-auto text-[13.5px] font-medium">{selected.size ? `${selected.size} selected` : 'Tap batteries to select them'}</span>
            {needing.length > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(needing.map((r) => r.b.id)))}>
                Select all needing charge
              </Button>
            )}
            <Button size="sm" variant="primary" icon={<Zap className="size-3.5" />} disabled={!selected.size} onClick={() => bulkLog('charged')}>
              Mark charged
            </Button>
            <Button size="sm" icon={<PlugZap className="size-3.5" />} disabled={!selected.size} onClick={() => bulkLog('charging')}>
              Put on charger
            </Button>
            <Button size="sm" disabled={!selected.size} onClick={() => bulkLog('used')}>
              Mark used
            </Button>
            <Button size="sm" variant="ghost" onClick={stopSelecting}>
              Cancel
            </Button>
          </div>
        )}
        <p className="mt-4 text-[12px] text-faint">
          Thresholds: charged ≥ {s.chargedVolts} V · weak &lt; {s.weakVolts} V · recharge after {s.staleHours} h (change in setup).
        </p>
        {canLogAny && (
          <p className="mt-1 text-[12px] text-faint max-sm:hidden">
            Shortcuts: point at a battery and press <kbd>S</kbd> swap (in robot), <kbd>O</kbd> on charger, <kbd>C</kbd> charged, <kbd>R</kbd> into robot, <kbd>U</kbd> used, <kbd>T</kbd> test, <kbd>N</kbd> note.
          </p>
        )}
      </div>
      {(adding || editing) && <BatteryDialog battery={editing} onClose={() => (setAdding(false), setEditing(null))} />}
      {swapOut !== undefined && (
        <SwapDialog
          from={swapOut}
          loggable={loggable}
          scope={scope}
          onPick={(out, incoming) => (setSwapOut(undefined), intoRobot(incoming, out))}
          onClose={() => setSwapOut(undefined)}
        />
      )}
      {guide && <BatteryGuide onClose={() => setGuide(false)} />}
      {labels && <LabelsDialog batteries={rows.filter((r) => !r.b.retired).map((r) => r.b)} onClose={() => setLabels(false)} />}
    </div>
  );
}

type Row = { b: Battery; st: ReturnType<typeof batteryStatus> };

type ColId = 'needs' | 'charging' | 'charged' | 'robot' | 'retired';
const DRAG_TYPE = 'application/x-teamhub-battery';
/** Board columns, in the order a battery moves through them (the same loop as the guide). */
const COLUMNS: { id: ColId; title: string; states: BatState[]; dot: string; empty: string }[] = [
  { id: 'needs', title: 'Needs charging', states: ['needs_charge', 'weak', 'unknown'], dot: 'bg-warning', empty: 'Nothing waiting. Nice.' },
  { id: 'charging', title: 'On charger', states: ['charging'], dot: 'bg-muted', empty: 'Drag a battery here when you plug it in.' },
  { id: 'charged', title: 'Charged', states: ['charged'], dot: 'bg-success', empty: 'No charged batteries yet.' },
  { id: 'robot', title: 'In robot', states: ['in_robot'], dot: 'bg-accent', empty: 'Drag a charged battery here, or use Swap battery.' },
  { id: 'retired', title: 'Retired', states: ['retired'], dot: 'bg-faint', empty: 'No retired batteries.' },
];

/**
 * Swap battery: pick what goes into the robot. Ready batteries come first (charged, then on the charger), highest
 * voltage first; weak ones last. Number keys 1–9 pick from the list on a laptop.
 */
function SwapDialog({ from, loggable, scope, onPick, onClose }: { from: Battery | null; loggable: Row[]; scope: string | null; onPick: (out: Battery | null, incoming: Battery) => void; onClose: () => void }) {
  const inRobot = loggable.filter((r) => r.st.state === 'in_robot');
  const [out, setOut] = useState<Battery | null>(from ?? inRobot[0]?.b ?? null);
  const sameTeam = (b: Battery) => !out || (b.team_id ?? scope) === (out.team_id ?? scope);
  const rank = { charged: 0, charging: 1, unknown: 2, needs_charge: 3, weak: 4, in_robot: 5, retired: 6 };
  const options = loggable
    .filter((r) => r.st.state !== 'in_robot' && sameTeam(r.b))
    .sort((x, y) => rank[x.st.state] - rank[y.st.state] || (y.st.voltage ?? 0) - (x.st.voltage ?? 0) || x.b.label.localeCompare(y.b.label));
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
      const r = options[Number(e.key) - 1];
      if (!r) return;
      e.preventDefault();
      pick.current(out, r.b);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [options, out]);
  return (
    <Dialog open onOpenChange={(x) => !x && onClose()} title={out ? `Swap out ${out.label}` : 'Put a battery in the robot'} size="sm">
      {!from && inRobot.length > 1 && (
        <div className="mb-3">
          <p className="mb-1.5 text-[12.5px] font-medium text-muted">Taking out</p>
          <div className="flex flex-wrap gap-1.5">
            {inRobot.map((r) => (
              <Button key={r.b.id} size="sm" variant={out?.id === r.b.id ? 'primary' : 'secondary'} onClick={() => setOut(r.b)}>
                {r.b.label} <TeamBadge teamId={r.b.team_id} />
              </Button>
            ))}
          </div>
        </div>
      )}
      {out && <p className="mb-2 text-[13px] text-muted">{out.label} will be marked used. Pick the battery going in:</p>}
      {!options.length ? (
        <p className="text-[13px] text-muted">No other batteries to swap in.</p>
      ) : (
        <div className="relative -mx-1 max-h-[60vh] space-y-1 overflow-y-auto px-1">
          {options.map((r, i) => {
            const L = STATE_LABEL[r.st.state];
            return (
              <BareButton
                key={r.b.id}
                type="button"
                autoFocus={i === 0}
                onClick={() => onPick(out, r.b)}
                className="flex w-full items-center gap-3 rounded-md border border-border px-3 py-2 text-left hover:bg-bg-subtle focus-visible:outline-2 focus-visible:outline-accent"
              >
                {i < 9 && <kbd className="w-4 shrink-0 text-center text-[11.5px] text-faint max-sm:hidden">{i + 1}</kbd>}
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">{r.b.label}</span>
                  <span className="block text-[12px] text-muted">
                    {r.st.lastCharged ? (
                      <>
                        Charged <RelativeTime date={r.st.lastCharged} />
                      </>
                    ) : (
                      'No charge logged'
                    )}
                  </span>
                </span>
                {r.st.voltage != null && <span className="tabular text-[13.5px] font-medium">{r.st.voltage.toFixed(2)} V</span>}
                <StatusPill label={L.label} tone={L.tone} />
              </BareButton>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}

/** Printable QR labels: scanning one with a phone camera opens this tab with that battery highlighted. */
function LabelsDialog({ batteries, onClose }: { batteries: Battery[]; onClose: () => void }) {
  const grid = useRef<HTMLDivElement>(null);
  const url = (id: string) => `${location.origin}${import.meta.env.BASE_URL}batteries?b=${id}`;
  const print = () => {
    const w = window.open('', '_blank');
    if (!w || !grid.current) return toast.error('Your browser blocked the print window. Allow pop-ups for this site and try again.');
    w.document.write(
      `<!doctype html><title>Battery labels</title><style>body{margin:10mm;font-family:system-ui,sans-serif}.g{display:grid;grid-template-columns:repeat(4,1fr);gap:5mm}` +
        `.l{border:1px dashed #999;padding:3mm;text-align:center;break-inside:avoid}.l svg{width:30mm;height:30mm}.l p{margin:1mm 0 0;font-size:16pt;font-weight:700}</style>` +
        `<div class="g">${grid.current.innerHTML}</div>`,
    );
    w.document.close();
    w.focus();
    w.print();
  };
  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title="Battery labels"
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" icon={<Printer className="size-4" />} onClick={print}>
            Print
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-muted">
        Print these and stick one on each battery. Scanning a label with a phone camera opens that battery here, ready to log. Only people signed in to TeamHub can see it.
      </p>
      <div ref={grid} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {batteries.map((b) => (
          <div key={b.id} className="l rounded-md border border-dashed border-border p-2 text-center">
            <QRCode value={url(b.id)} size={96} className="mx-auto" label={`QR code for battery ${b.label}`} />
            <p className="mt-1 text-[15px] font-bold">{b.label}</p>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function BatteryCard({
  b,
  st,
  logs,
  onEdit,
  highlight,
  selecting,
  selected,
  onToggle,
  onIntoRobot,
  onSwap,
  active,
  onActive,
  compact,
  chargingSince,
  draggable,
}: {
  b: Battery;
  st: ReturnType<typeof batteryStatus>;
  logs: BatLog[];
  onEdit: () => void;
  highlight: boolean;
  selecting: boolean;
  selected: boolean;
  onToggle: () => void;
  onIntoRobot: () => void;
  onSwap: () => void;
  active: boolean;
  onActive: (on: boolean) => void;
  compact: boolean;
  chargingSince: string | null;
  draggable: boolean;
}) {
  const sb = useSupabase();
  const me = useMe();
  const qc = useQueryClient();
  const ref = useRef<HTMLDivElement>(null);
  const [testing, setTesting] = useState<'tested' | 'note' | null>(null);
  const [afterCharge, setAfterCharge] = useState(false);
  const [volts, setVolts] = useState('');
  const [note, setNote] = useState('');
  const canLog = canWith(me, 'batteries.log', b.team_id) && !b.retired;
  // Compact cards open to the full card on tap; a scanned label opens its card too.
  const [expanded, setExpanded] = useState(highlight);
  useEffect(() => {
    if (!highlight) return;
    setExpanded(true);
    ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [highlight]);
  const log = async (kind: BatLog['kind'], voltage: number | null = null, n: string | null = null) => {
    const { error } = await sb.from('bat_logs').insert({ battery_id: b.id, kind, voltage, note: n, by: me.id });
    if (error) {
      toast.error(friendlyError(error));
      return false;
    }
    qc.invalidateQueries({ queryKey: ['batteries'] });
    return true;
  };
  // One tap: most people don't measure after charging. The toast offers to add a reading (saved as a test).
  const charged = async () => {
    if (!(await log('charged'))) return;
    toast.success(`${b.label} charged`, { label: 'Add voltage', onClick: () => (setVolts(''), setAfterCharge(true), setTesting('tested')) });
  };
  const openTest = () => (setVolts(''), setAfterCharge(false), setTesting('tested'));
  const saveTest = async () => {
    const v = volts ? Number(volts) : null;
    if (testing === 'tested' && v == null) return toast.error('Enter the voltage');
    if (await log(testing!, v, testing === 'note' ? note.trim() || null : null)) setTesting(null);
  };
  // Labels are verbs ("Mark charged", not "Charged") so buttons never look like the status badge.
  type Action = { id: string; key: string; label: string; icon?: ReactNode; run: () => unknown };
  const A: Record<string, Action> = {
    charging: { id: 'charging', key: 'O', label: 'Put on charger', icon: <PlugZap className="size-3.5" />, run: () => log('charging').then((ok) => ok && toast.success(`${b.label} on the charger`)) },
    charged: { id: 'charged', key: 'C', label: 'Mark charged', icon: <Zap className="size-3.5" />, run: charged },
    in_robot: { id: 'in_robot', key: 'R', label: 'Put in robot', icon: <Bot className="size-3.5" />, run: onIntoRobot },
    used: { id: 'used', key: 'U', label: 'Mark used', run: () => log('used') },
    tested: { id: 'tested', key: 'T', label: 'Test voltage', icon: <Gauge className="size-3.5" />, run: openTest },
    note: { id: 'note', key: 'N', label: 'Add note', icon: <StickyNote className="size-3.5" />, run: () => (setNote(''), setTesting('note')) },
    ...(st.state === 'in_robot' ? { swap: { id: 'swap', key: 'S', label: 'Swap out', icon: <ArrowLeftRight className="size-3.5" />, run: onSwap } } : {}),
  };
  // The likely next steps for where the battery is; everything else stays one tap away under "More".
  const mainIds: Record<typeof st.state, string[]> = {
    needs_charge: ['charging', 'charged'],
    weak: ['charging', 'charged'],
    unknown: ['charging', 'charged'],
    charging: ['charged'],
    charged: ['in_robot', 'used'],
    in_robot: ['swap', 'used'],
    retired: [],
  };
  const main = mainIds[st.state].map((id) => A[id]);
  const more = Object.values(A).filter((a) => !mainIds[st.state].includes(a.id) && a.id !== st.state);
  const actions = useRef(A);
  actions.current = A;
  useEffect(() => {
    if (!active || !canLog || selecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"]') || document.querySelector('[role="dialog"], [role="menu"]')) return;
      const a = Object.values(actions.current).find((x) => x.key === e.key.toUpperCase());
      if (!a) return;
      e.preventDefault();
      a.run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, canLog, selecting]);
  const L = STATE_LABEL[st.state];
  // Logs arrive newest first; the latest one can be undone by whoever logged it (or a manager).
  const latest = logs[0];
  const canUndo = !!latest && (latest.by === me.id || canWith(me, 'batteries.manage', b.team_id));
  const undo = async () => {
    const { error } = await sb.from('bat_logs').delete().eq('id', latest!.id);
    if (error) return toast.error(friendlyError(error));
    toast.success('Log entry removed');
    qc.invalidateQueries({ queryKey: ['batteries'] });
  };
  const charging = st.state === 'charging';
  // The column heading already names the status; the badge only appears when it says more (weak, unknown, retired).
  const extraBadge = st.state === 'weak' || st.state === 'unknown' || st.state === 'retired';
  const wrap = {
    ref,
    className: highlight ? 'rounded-lg ring-2 ring-accent ring-offset-2 ring-offset-bg' : undefined,
    onMouseEnter: () => onActive(true),
    onMouseLeave: () => onActive(false),
    onFocus: () => onActive(true),
    draggable,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(DRAG_TYPE, b.id);
      e.dataTransfer.effectAllowed = 'move';
    },
  };
  if (compact && !expanded) {
    const [first, ...rest] = [...main, ...more];
    return (
      <div {...wrap}>
        <Card className={`flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-2 ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}>
          {selecting && canLog && <Checkbox size="lg" checked={selected} onChange={onToggle} label={<span className="sr-only">Select {b.label}</span>} />}
          <BareButton type="button" onClick={() => setExpanded(true)} className="flex min-w-0 grow basis-32 items-center gap-2 py-1 text-left" title="Show details">
            <span className="text-[15px] font-semibold">{b.label}</span>
            {charging && <BatteryCharging className="size-4 shrink-0 text-info motion-safe:animate-pulse" aria-label="Charging" />}
            {extraBadge && <StatusPill label={L.label} tone={L.tone} />}
            <span className="tabular truncate text-[12.5px] text-muted">
              {charging && chargingSince ? (
                <>
                  plugged in <RelativeTime date={chargingSince} />
                </>
              ) : st.voltage != null ? (
                `${st.voltage.toFixed(2)} V`
              ) : st.lastCharged ? (
                <>
                  charged <RelativeTime date={st.lastCharged} />
                </>
              ) : null}
            </span>
          </BareButton>
          {canLog && !selecting && first && (
            <div className="ml-auto flex items-center gap-1">
              <Button size="sm" variant="primary" icon={first.icon} onClick={first.run} title={`${first.label} (${first.key})`} aria-keyshortcuts={first.key}>
                {first.label}
              </Button>
              {rest.length > 0 && (
                <Menu
              trigger={
                <IconButton label={`More actions for ${b.label}`} size="sm">
                  <ChevronDown className="size-4" />
                </IconButton>
              }
              items={rest.map((a) => ({ label: a.label, icon: a.icon, hint: a.key, onSelect: () => void a.run() }))}
            />
              )}
            </div>
          )}
        </Card>
      </div>
    );
  }
  return (
    <div {...wrap}>
    <Card className={`p-3.5 ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}>
      <div className="flex items-start gap-3">
        {selecting && canLog && <Checkbox size="lg" checked={selected} onChange={onToggle} label={<span className="sr-only">Select {b.label}</span>} />}
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-semibold">{b.label}</p>
          <p className="text-[12px] text-muted">
            {b.type ?? 'Battery'} · {st.cycles} charge{st.cycles === 1 ? '' : 's'} <TeamBadge teamId={b.team_id} />
          </p>
        </div>
        {extraBadge && <StatusPill label={L.label} tone={L.tone} />}
        {compact && (
          <IconButton label="Show less" size="sm" onClick={() => setExpanded(false)}>
            <ChevronUp className="size-4" />
          </IconButton>
        )}
        {canWith(me, 'batteries.manage', b.team_id) && (
          <IconButton label="Edit battery" size="sm" onClick={onEdit}>
            <MoreHorizontal className="size-4" />
          </IconButton>
        )}
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="text-[12.5px] text-muted">
          {st.voltage != null && <p className="tabular text-[20px] font-semibold text-fg">{st.voltage.toFixed(2)} V</p>}
          {charging && chargingSince ? (
            <p className="flex items-center gap-1 font-medium text-info">
              <BatteryCharging className="size-3.5 motion-safe:animate-pulse" aria-hidden /> Plugged in <RelativeTime date={chargingSince} />
            </p>
          ) : st.lastCharged ? (
            <p>
              Charged <RelativeTime date={st.lastCharged} />
            </p>
          ) : (
            <p>No charge logged yet</p>
          )}
        </div>
        {st.volts.length > 1 && <Sparkline values={st.volts.slice(-20)} width={90} height={32} label="Voltage history" />}
      </div>
      {charging && <div className="mt-3 h-1 rounded-full bg-info opacity-60 motion-safe:animate-pulse" aria-hidden />}
      {canLog && !selecting && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {main.slice(0, 1).map((a) => (
            <Button key={a.id} size="sm" variant="primary" icon={a.icon} onClick={a.run} title={`${a.label} (${a.key})`} aria-keyshortcuts={a.key}>
              {a.label}
            </Button>
          ))}
          <Menu
            trigger={
              <IconButton label="More actions" size="sm">
                <ChevronDown className="size-4" />
              </IconButton>
            }
            items={[...main.slice(1), ...more].map((a) => ({ label: a.label, icon: a.icon, hint: a.key, onSelect: () => void a.run() }))}
          />
        </div>
      )}
      {canUndo && (
        <p className="mt-2 text-[12px] text-muted">
          Last: {latest!.kind === 'tested' ? `tested${latest!.voltage != null ? ` at ${latest!.voltage.toFixed(2)} V` : ''}` : LOG_WORD[latest!.kind]} <RelativeTime date={latest!.at} />{' '}
          <BareButton type="button" className="font-medium text-accent hover:underline" onClick={undo}>
            Undo
          </BareButton>
        </p>
      )}
      {logs.find((l) => l.kind === 'note') && <p className="mt-2 truncate text-[12px] text-muted"><StickyNote className="mr-1 inline size-3.5" aria-hidden />{logs.find((l) => l.kind === 'note')!.note}</p>}
      <Dialog
        open={!!testing}
        onOpenChange={(v) => !v && setTesting(null)}
        title={testing === 'note' ? `Note on ${b.label}` : afterCharge ? `${b.label} voltage after charging` : `Test ${b.label}`}
        size="sm"
        footer={
          <Button variant="primary" onClick={saveTest}>
            Save
          </Button>
        }
      >
        {testing === 'note' ? (
          <Textarea rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. connector loose" aria-label="Note" />
        ) : (
          <>
            <Field label="Voltage">
              {(id) => (
                <Input
                  id={id}
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={0}
                  max={20}
                  value={volts}
                  onChange={(e) => setVolts(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && saveTest()}
                  autoFocus
                />
              )}
            </Field>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {QUICK_VOLTS.map((v) => (
                <Button key={v} size="sm" className="tabular" onClick={async () => (await log('tested', v)) && setTesting(null)}>
                  {v.toFixed(1)} V
                </Button>
              ))}
            </div>
            <p className="mt-1.5 text-[12px] text-muted">Tap a reading to save it, or type the exact number.</p>
          </>
        )}
      </Dialog>
    </Card>
    </div>
  );
}

/** Common resting voltages for 12 V NiMH FTC packs, for one-tap test entries. */
const QUICK_VOLTS = [12.8, 13.2, 13.5, 13.8, 14.0];

const LOG_WORD: Record<BatLog['kind'], string> = { charged: 'charged', tested: 'tested', used: 'used', note: 'note', charging: 'put on charger', in_robot: 'put in robot' };

function BatteryDialog({ battery, onClose }: { battery: Battery | null; onClose: () => void }) {
  const sb = useSupabase();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const scope = useTeamScope();
  const [v, setV] = useState({ label: battery?.label ?? '', type: battery?.type ?? '', purchased: battery?.purchased ?? '', notes: battery?.notes ?? '', retired: battery?.retired ?? false, team_id: battery ? battery.team_id : scope });
  const save = async () => {
    if (!validateRequired()) return;
    if (!v.label.trim()) return toast.error('Give it a label, e.g. “B3”');
    const row = { ...v, label: v.label.trim(), type: v.type || null, purchased: v.purchased || null, notes: v.notes || null };
    const res = battery ? await sb.from('bat_batteries').update(row).eq('id', battery.id) : await sb.from('bat_batteries').insert(row);
    if (res.error) return toast.error(friendlyError(res.error));
    qc.invalidateQueries({ queryKey: ['batteries'] });
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title={battery ? `Edit ${battery.label}` : 'Add a battery'}
      footer={
        <>
          {battery && (
            <Menu
              trigger={<Button variant="ghost" className="mr-auto">More…</Button>}
              items={[
                {
                  label: 'Delete battery and its log',
                  danger: true,
                  onSelect: async () => {
                    if (!(await confirm({ title: `Delete ${battery.label}?`, danger: true, confirmLabel: 'Delete' }))) return;
                    const { error } = await sb.from('bat_batteries').delete().eq('id', battery.id);
                    if (error) return toast.error(friendlyError(error));
                    qc.invalidateQueries({ queryKey: ['batteries'] });
                    onClose();
                  },
                },
              ]}
            />
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Label" required>{(id) => <Input id={id} autoFocus maxLength={40} value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} placeholder="B3" />}</Field>
          <Field label="Type" optional>{(id) => <Input id={id} maxLength={60} value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })} placeholder="12V NiMH 3000mAh" />}</Field>
        </div>
        <Field label="Purchased" optional>{(id) => <Input id={id} type="date" value={v.purchased} onChange={(e) => setV({ ...v, purchased: e.target.value })} />}</Field>
        <Field label="Notes" optional>{(id) => <Textarea id={id} rows={2} maxLength={500} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />}</Field>
        <TeamScopePicker value={v.team_id} onChange={(team_id) => setV({ ...v, team_id })} perm="batteries.manage" />
        <ScopeVisibility teamId={v.team_id} />
        {battery && <Switch checked={v.retired} onChange={(retired) => setV({ ...v, retired })} label="Retired" description="Retired batteries are hidden and never count as needing a charge." />}
      </div>
    </Dialog>
  );
}
