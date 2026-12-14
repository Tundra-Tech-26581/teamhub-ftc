/**
 * Shop TV board (Tundra Tech customization, CUSTOMIZATIONS.md): what the practice TV shows between matches instead of
 * a bare waiting screen. A big clock, the countdown to the next competition (from the calendar+driver-practice
 * integration, through the `driver-practice.board.countdown` slot), and a column of cards that scrolls slowly when it
 * doesn't fit: the Home cards of the turned-on tabs (open repairs, team tasks, batteries to charge, low stock…). A
 * practice match still takes over the TV by itself. Which cards show is saved on this screen.
 */
import { Component, Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { QRCode, formatDate } from '@teamhub/ui';
import { Slot as SdkSlot, runtime } from '@teamhub/sdk';

export interface BoardCard {
  key: string;
  title: string;
  component: ComponentType<{ teamId: string | null }>;
}

/** Cards that make sense on a shared screen, in this order, when the screen hasn't picked its own. */
export const BOARD_DEFAULT = [
  'driver-practice:week',
  'calendar:up-next',
  'events:next-event',
  'competition-day:next-match',
  'tasks:in-progress',
  'repairs:open',
  'batteries:needs-charge',
  'announcements:pinned',
  'inventory:low',
  'manufacture:queue',
  'purchases:to-order',
];

/** Card names saved on TVs before these cards moved into their tabs. */
const RENAMED: Record<string, string> = {
  'board:practice': 'driver-practice:week',
  'board:tasks': 'tasks:in-progress',
  'board:repairs': 'repairs:open',
  'board:announcements': 'announcements:pinned',
};
export const currentCardKeys = (keys: string[]) => keys.map((k) => RENAMED[k] ?? k);

/** Every card this screen could show: each turned-on tab's Home cards. */
export function boardCards(): BoardCard[] {
  return runtime().modules.flatMap((m) =>
    (m.client.widgets ?? []).map((w) => ({
      key: `${m.manifest.id}:${w.id}`,
      title: `${m.manifest.name}: ${w.title}`,
      component: w.component,
    })),
  );
}

export function Board({
  teamId,
  cards,
  liveUrl,
  lastMatch,
}: {
  teamId: string | null;
  cards: string[];
  liveUrl: string;
  lastMatch: ReactNode;
}) {
  const all = new Map(boardCards().map((c) => [c.key, c]));
  const shown = currentCardKeys(cards)
    .map((k) => all.get(k))
    .filter((c): c is BoardCard => !!c);
  const now = useClock();
  return (
    <div className="dark relative flex min-h-0 flex-1 gap-[3vw] px-[3vw] pb-[3vh] text-fg" data-board>
      <div className="flex w-[34%] shrink-0 flex-col justify-center gap-[3vh]">
        <div>
          <p className="tabular text-[min(11vw,20vh)] font-bold leading-[0.9] tracking-tight text-white">
            {now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')}
          </p>
          <p className="mt-[1vh] text-[min(2.4vw,3.6vh)] font-medium text-white/70">
            {formatDate(now, { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
        </div>
        <SdkSlot name="driver-practice.board.countdown" props={{ teamId }} />
        {lastMatch}
        <div className="flex items-center gap-4">
          <div className="shrink-0 rounded-xl bg-white p-2">
            <QRCode value={liveUrl} size={96} label="Open live scoring" />
          </div>
          <p className="text-[min(1.5vw,2.3vh)] leading-snug text-white/60">
            Scan to score a practice match. This screen switches to the match by itself.
          </p>
        </div>
      </div>
      <Scroller>
        {shown.map((c) => (
          <Slot key={c.key} card={c} teamId={teamId} />
        ))}
      </Scroller>
    </div>
  );
}

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/**
 * The card column. Text is scaled up for across-the-room reading, and when the cards are taller than the screen it
 * scrolls down slowly, waits, and starts over.
 */
function Scroller({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1.3);
  useEffect(() => {
    const fit = () => setZoom(Math.max(1, Math.min(2.2, window.innerWidth / 1100)));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  useEffect(() => {
    let raf = 0;
    let y = 0;
    let wait = performance.now() + 8000;
    let last = performance.now();
    const step = (t: number) => {
      const b = box.current;
      const i = inner.current;
      const dt = t - last;
      last = t;
      if (b && i) {
        const over = i.getBoundingClientRect().height - b.clientHeight;
        if (over <= 4) y = 0;
        else if (t >= wait) {
          y += (dt / 1000) * 40;
          if (y >= over) {
            y = over;
            wait = t + 8000 + 1; // pause at the bottom, then jump back to the top
            setTimeout(() => {
              y = 0;
              wait = performance.now() + 8000;
            }, 8000);
          }
        }
        i.style.transform = `translateY(${-y / zoom}px)`;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [zoom]);
  return (
    <div
      ref={box}
      className="relative min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_3%,black_94%,transparent)]"
    >
      {/* Links on the cards go nowhere here: a tap on a touch TV shouldn't leave the board. */}
      <div
        ref={inner}
        className="pointer-events-none columns-1 gap-4 py-[2vh] [@media(min-aspect-ratio:16/10)]:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid [&>*:empty]:hidden"
        style={{ zoom }}
      >
        {children}
      </div>
    </div>
  );
}

/** One card: loaded on its own, and a card that fails is left out instead of taking the board down. */
function Slot({ card, teamId }: { card: BoardCard; teamId: string | null }) {
  const C = card.component;
  return (
    <div data-board-card={card.key}>
      <Skip>
        <Suspense fallback={null}>
          <C teamId={teamId} />
        </Suspense>
      </Skip>
    </div>
  );
}

class Skip extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
