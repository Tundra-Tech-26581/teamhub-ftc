import { Fragment, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  Eye,
  Grid3x3,
  MousePointerClick,
  RotateCcw,
  Send,
} from 'lucide-react';
import { Button, Dialog, Segmented } from '@teamhub/ui';

export type GuideRole = 'scout' | 'lead' | 'pit';

/** The match loop a scout repeats all day, drawn left to right (top to bottom on phones). */
const LOOP: { title: string; body: string; icon: ReactNode }[] = [
  {
    title: 'Robot loads',
    body: 'Your station picks the team for this match.',
    icon: <MousePointerClick className="size-4" />,
  },
  { title: 'Watch it', body: 'Only your robot, the whole match.', icon: <Eye className="size-4" /> },
  {
    title: 'Tap as it happens',
    body: 'Counters during the match, not after.',
    icon: <ClipboardCheck className="size-4" />,
  },
  { title: 'Submit', body: 'Endgame and notes, then Submit.', icon: <Send className="size-4" /> },
];

function MatchLoop() {
  return (
    <div>
      <div className="flex flex-col items-stretch gap-1 sm:flex-row sm:items-center">
        {LOOP.map((s, i) => (
          <Fragment key={s.title}>
            <div className="flex-1 rounded-lg border border-border bg-surface p-2.5 text-center">
              <p className="flex items-center justify-center gap-1.5 text-[13px] font-semibold">
                <span className="text-accent">{s.icon}</span>
                {s.title}
              </p>
              <p className="mt-1 text-[12px] text-muted">{s.body}</p>
            </div>
            {i < LOOP.length - 1 && (
              <div className="flex shrink-0 justify-center text-accent">
                <ArrowDown className="size-4 sm:hidden" aria-hidden />
                <ArrowRight className="size-4 max-sm:hidden" aria-hidden />
              </div>
            )}
          </Fragment>
        ))}
      </div>
      <p className="mt-2 flex items-center justify-end gap-1 text-[12px] text-faint">
        <RotateCcw className="size-3.5" aria-hidden /> After Submit the next match loads by itself. Repeat all
        day.
      </p>
    </div>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-[13px] marker:font-semibold marker:text-accent">
      {children}
    </ol>
  );
}
function Tips({ children }: { children: ReactNode }) {
  return <ul className="space-y-1.5 text-[13px]">{children}</ul>;
}
function Tip({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
      <span>{children}</span>
    </li>
  );
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[14px] font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function ScoutGuide() {
  return (
    <div className="space-y-5">
      <Section title="Every match">
        <p className="mb-2 text-[13px] text-muted">
          You watch one robot slot all day. TeamHub picks the robot; you count and tap Submit.
        </p>
        <MatchLoop />
      </Section>
      <Section title="Getting started">
        <Steps>
          <li>Check the event at the top of Scouting is today's competition.</li>
          <li>
            Tap <b>Scout</b>, then <b>Match scouting</b>.
          </li>
          <li>
            Tap <b>your station</b> (Red 1, Red 2, Blue 1 or Blue 2). Your scouting lead tells you which. Use{' '}
            <b>Any</b> only when you're filling in for different robots.
          </li>
          <li>
            The big card shows your robot for this match. If it's our own team, tap <b>Skip</b> and take the
            break.
          </li>
          <li>
            Fell behind? Tap <b>jump to</b> the live match under the match bar.
          </li>
        </Steps>
      </Section>
      <Section title="Good scouting">
        <Tips>
          <Tip>Watch only your robot. Following a great play elsewhere means missed counts.</Tip>
          <Tip>
            Count what the form asks, the same way every match. Unsure what counts? Ask the lead between
            matches.
          </Tip>
          <Tip>A robot that didn't move still gets an entry: zeros are data, a missing entry is a gap.</Tip>
          <Tip>Notes are for what numbers miss: broke down, tipped, defense, penalties, driver skill.</Tip>
          <Tip>
            Facts, not opinions. "Lost a wheel at 1:10" helps the pick list; "bad robot" doesn't. Keep it
            respectful.
          </Tip>
        </Tips>
      </Section>
      <div className="flex gap-3 rounded-lg border border-border p-3">
        <CloudOff className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
        <div className="text-[13px]">
          <p className="font-semibold">No Wi-Fi? Keep scouting.</p>
          <p className="mt-0.5 text-muted">
            Submit works without signal. A yellow bar counts entries <b>waiting to upload</b>; they go up by
            themselves when signal comes back. Don't clear your browser while they wait. A red bar means you
            were signed out: sign in and tap <b>Try again</b>.
          </p>
        </div>
      </div>
      <p className="text-[12.5px] text-muted">
        Before the event: charge your phone, bring a power bank (the screen stays on while scouting) and open
        Scout once on Wi-Fi.
      </p>
    </div>
  );
}

function LeadGuide({ canForms }: { canForms: boolean }) {
  return (
    <div className="space-y-5">
      <Section title="Before the event">
        <Steps>
          <li>
            {canForms ? (
              <>
                Check the forms under <b>Forms</b>.
              </>
            ) : (
              'Check the forms (Captains, Mentors and the Scouting Lead can edit them).'
            )}{' '}
            Keep only what FTCScout can't tell you: it already has scores, penalties and rankings.
          </li>
          <li>
            Pick the event and check its team list and schedule load. FTCScout often has neither until after
            the event: tap <b>Add the schedule</b> on the Scout screen and paste it from the paper schedule
            (Google Lens on a phone can copy the text from a photo). Every scout gets their robot filled in
            from it, and FTCScout’s schedule takes over if it’s published later.
          </li>
          <li>
            Check the schedule has start times (from the paper, or <b>Fill in times</b>). Then everyone on our teams
            gets a phone notification before each of their matches and when to queue. During the event, tap{' '}
            <b>›</b> next to <b>On the field</b> when a new match starts, so the times follow the event when it runs
            late.
          </li>
          <li>
            When the scoreboard shows rankings, tap the pencil next to <b>League</b> and type our league rank. The team
            gets a notification, and FIRST’s published ranking takes over again the next day.
          </li>
          <li>
            Two events in one day? At the second one, tap <b>Copy it here</b> (or Insights &gt; <b>Copy from another
            event</b>) to bring over the first event’s pit interviews and match scouting. They count in averages and the
            pick list, but the new event’s matches still need scouting.
          </li>
          <li>
            Assign four scouts to Red 1, Red 2, Blue 1 and Blue 2, and plan shift changes every 10 to 12
            matches.
          </li>
          <li>
            Send pit scouts out with <b>Teams &gt; Pit interviews</b> before qualifications start.
          </li>
        </Steps>
      </Section>
      <Section title="During matches: watch coverage">
        <div className="flex gap-3 rounded-lg border border-border p-3">
          <Grid3x3 className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
          <div className="text-[13px]">
            <p>
              <b>Teams &gt; By match</b> shows every robot in every match.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
              <span className="rounded-md border border-success/40 bg-success-soft px-2 py-0.5">
                Green: scouted
              </span>
              <span className="rounded-md border border-warning/40 bg-warning-soft px-2 py-0.5">
                Yellow: on a phone, uploading
              </span>
              <span className="rounded-md border border-danger/50 bg-danger-soft px-2 py-0.5">
                Red: played, missed
              </span>
              <span className="rounded-md border border-border bg-surface px-2 py-0.5">
                Plain: still to come
              </span>
            </div>
            <p className="mt-2 text-muted">
              Check it every few matches. A red cell means a scout is off-station or behind: fix the cause
              first, then tap the cell to fill it from video or notes. <b>Gaps and next 3</b> shows the
              upcoming matches so you can plan breaks.
            </p>
          </div>
        </div>
      </Section>
      <Section title="After qualifications">
        <Steps>
          <li>
            <b>Insights</b> ranks teams by your scouting plus FTCScout OPR. Compare up to three side by side.
          </li>
          <li>
            <b>Pick list</b>: drag teams into order, add notes, and mark anyone you won't pick. Settle it with
            the drive team before alliance selection.
          </li>
        </Steps>
      </Section>
    </div>
  );
}

function PitGuide() {
  return (
    <div className="space-y-5">
      <Section title="Pit interviews">
        <Steps>
          <li>
            Open <b>Teams</b> and choose <b>Pit interviews</b>. <b>Not done</b> lists who's left.
          </li>
          <li>
            Tap <b>Interview</b> next to a team; their number fills in. Ask the questions on the form, then
            Submit.
          </li>
          <li>Interview every team before qualifications start. The checklist turns green as you go.</li>
        </Steps>
      </Section>
      <Section title="Being a good guest">
        <Tips>
          <Tip>
            Ask if now is a good time. Teams fixing a robot or about to queue come first; come back later.
          </Tip>
          <Tip>Keep it to a few minutes and thank them.</Tip>
          <Tip>
            Write what they told you, and note anything you saw yourself (drivetrain, mechanisms) separately.
          </Tip>
          <Tip>A photo helps the pick list meeting, but ask before taking one.</Tip>
        </Tips>
      </Section>
    </div>
  );
}

/** "How scouting works": one view each for match scouts, the scouting lead and pit scouts. */
export function ScoutingGuide({
  onClose,
  canForms,
  initial = 'scout',
}: {
  onClose: () => void;
  canForms: boolean;
  initial?: GuideRole;
}) {
  const [role, setRole] = useState<GuideRole>(initial);
  return (
    <Dialog
      open
      onOpenChange={(x) => !x && onClose()}
      title="How scouting works"
      size="xl"
      footer={
        <Button variant="primary" onClick={onClose}>
          Got it
        </Button>
      }
    >
      <div className="space-y-4">
        <Segmented
          value={role}
          onChange={setRole}
          options={[
            { value: 'scout', label: 'Match scouts' },
            { value: 'lead', label: 'Lead' },
            { value: 'pit', label: 'Pit scouts' },
          ]}
        />
        {role === 'scout' ? (
          <ScoutGuide />
        ) : role === 'lead' ? (
          <LeadGuide canForms={canForms} />
        ) : (
          <PitGuide />
        )}
      </div>
    </Dialog>
  );
}
