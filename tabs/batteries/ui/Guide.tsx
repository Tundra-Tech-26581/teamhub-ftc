import { Fragment, type ReactNode } from 'react';
import { ArrowDown, ArrowLeftRight, ArrowRight, CheckSquare, Gauge, PlugZap, QrCode, RotateCcw, Undo2, Zap } from 'lucide-react';
import { Button, Dialog, StatusPill } from '@teamhub/ui';
import { STATE_LABEL, type BatState } from './data';

/** The everyday loop, in order. Each step says what the state means and which button moves it on. */
const LOOP: { state: BatState; means: string; next: string; icon: ReactNode }[] = [
  { state: 'needs_charge', means: 'Used, or sitting too long.', next: 'Put on charger', icon: <PlugZap className="size-3.5" /> },
  { state: 'charging', means: 'Plugged into a charger.', next: 'Mark charged', icon: <Zap className="size-3.5" /> },
  { state: 'charged', means: 'Full and ready to go.', next: 'Swap battery', icon: <ArrowLeftRight className="size-3.5" /> },
  { state: 'in_robot', means: 'In the robot right now.', next: 'Mark used', icon: <RotateCcw className="size-3.5" /> },
];

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-[12px] font-semibold text-accent-fg">{n}</span>
      <div className="min-w-0">
        <p className="text-[14px] font-semibold">{title}</p>
        <div className="text-[13px] text-muted">{children}</div>
      </div>
    </li>
  );
}

/** The battery cycle as a flow: left to right on wide screens, top to bottom on phones. */
export function BatteryFlow() {
  return (
    <div>
      <div className="flex flex-col items-stretch gap-1 sm:flex-row sm:items-center">
        {LOOP.map((s) => {
          const L = STATE_LABEL[s.state];
          return (
            <Fragment key={s.state}>
              <div className="flex-1 rounded-lg border border-border bg-surface p-2.5 text-center">
                <StatusPill label={L.label} tone={L.tone} />
                <p className="mt-1.5 text-[12px] text-muted">{s.means}</p>
              </div>
              <div className="flex shrink-0 flex-col items-center justify-center px-1 py-0.5 text-center text-[11.5px] font-medium leading-tight text-accent sm:w-[4.5rem]">
                <span className="inline-flex items-center gap-1 sm:flex-col sm:gap-0.5">
                  {s.icon}
                  {s.next}
                </span>
                <ArrowDown className="size-4 sm:hidden" aria-hidden />
                <ArrowRight className="size-4 max-sm:hidden" aria-hidden />
              </div>
            </Fragment>
          );
        })}
        <p className="text-center text-[12px] text-faint sm:hidden">back to the start</p>
      </div>
      <p className="mt-1.5 flex items-center justify-end gap-1 text-[12px] text-faint max-sm:hidden">
        <RotateCcw className="size-3.5" aria-hidden /> Mark used sends it back to the start: Needs charging.
      </p>
      <p className="mt-2 text-[12px] text-faint">
        Also possible: <b>Weak</b> means a test reading came in low, so charge it or retire it. <b>Unknown</b> means nothing has been logged yet.
      </p>
    </div>
  );
}

/** "How it works": the flow, a getting-started list and the time-savers, in one dialog. */
export function BatteryGuide({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(x) => !x && onClose()} title="How battery tracking works" size="xl" footer={<Button variant="primary" onClick={onClose}>Got it</Button>}>
      <div className="space-y-5">
        <section>
          <p className="mb-2 text-[13px] text-muted">Every battery goes around the same loop, and the board has one column for each step. A battery sits in the column for where it is now; the blue button on its card moves it to the next column (on a laptop you can also drag it).</p>
          <BatteryFlow />
        </section>

        <section>
          <h3 className="mb-2 text-[14px] font-semibold">Getting started</h3>
          <ol className="space-y-3">
            <Step n={1} title="Add your batteries">
              A mentor uses <b>Add battery</b> once for each pack. Give them short labels like B1, B2, B3.
            </Step>
            <Step n={2} title="Label them">
              <span className="inline-flex items-center gap-1">
                <QrCode className="size-3.5" /> <b>Labels</b>
              </span>{' '}
              prints a QR code for each battery. Stick one on each pack. Scanning it with a phone camera jumps straight to that battery.
            </Step>
            <Step n={3} title="End of practice">
              <span className="inline-flex items-center gap-1">
                <CheckSquare className="size-3.5" /> <b>Select</b>
              </span>
              , then <b>Select all needing charge</b>, then <b>Put on charger</b>. That logs the whole pile in one go.
            </Step>
            <Step n={4} title="When they're full">
              Tap <b>Mark charged</b> on each one, or select them all and tap <b>Mark charged</b> once.
            </Step>
            <Step n={5} title="Swapping batteries">
              Tap <b>Swap battery</b> and pick the one going in. The best choice is at the top. The battery coming out is marked used automatically.
            </Step>
          </ol>
        </section>

        <section className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg border border-border p-3">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold">
              <Undo2 className="size-3.5" /> Made a mistake?
            </p>
            <p className="mt-1 text-[12.5px] text-muted">Tap Undo in the message that pops up, or Undo under the battery's last entry.</p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="flex items-center gap-1.5 text-[13px] font-semibold">
              <Gauge className="size-3.5" /> Have a voltmeter?
            </p>
            <p className="mt-1 text-[12.5px] text-muted">Use <b>Test voltage</b> (under the small arrow on each card) and tap the closest reading. Low readings flag a pack as weak before it fails in a match.</p>
          </div>
          <div className="rounded-lg border border-border p-3 max-sm:hidden">
            <p className="text-[13px] font-semibold">On a laptop?</p>
            <p className="mt-1 text-[12.5px] text-muted">
              Drag cards between columns, or point at a battery and press a key: <kbd>O</kbd> charger, <kbd>C</kbd> charged, <kbd>S</kbd> swap, <kbd>U</kbd> used, <kbd>T</kbd> test.
            </p>
          </div>
        </section>
      </div>
    </Dialog>
  );
}
