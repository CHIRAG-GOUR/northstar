import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { gsap, prefersMotion, useGSAP } from '@/lib/motion';

export interface TourStep {
  /** `data-tour` value of the element to highlight; none for a centred step. */
  target?: string;
  title: string;
  body: ReactNode;
}

export const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to NorthStar',
    body: 'A one-minute tour of what each control does. NorthStar answers one question each morning: which services need attention, and why?',
  },
  {
    target: 'nav',
    title: 'Four pages',
    body: 'Overview is where to start. Service Explorer investigates one service, Insights lists every pattern found with the comparison behind it, and Data Quality shows what was wrong with the source data. Your filters carry over between pages.',
  },
  {
    target: 'service',
    title: 'Pick a service',
    body: 'Show all eight services together, or choose one. Every number, chart and alert on the page follows this choice. Choosing one service also unlocks p95 latency and the normal-range band on the chart.',
  },
  {
    target: 'dates',
    title: 'Set the date range',
    body: 'From and To limit every section to those days. Week-over-week comparisons need a range ending at least 14 days into the data.',
  },
  {
    target: 'presets',
    title: 'Quick ranges',
    body: 'One click for all 30 days, the last 14 or the last 7. The highlighted button is the range in use.',
  },
  {
    target: 'reset',
    title: 'Reset filters',
    body: 'Back to all services, all dates and an empty search. It is greyed out when there is nothing to reset.',
  },
  {
    target: 'kpis',
    title: 'The headline numbers',
    body: 'Requests, error rate and cost for your selection, each with its change over the last 7 days compared with the 7 before. The ⓘ icon explains each calculation. "Needs attention" counts the services an alert rule flagged.',
  },
  {
    target: 'chart',
    title: 'Daily trend',
    body: 'The tabs switch between requests, error rate, cost and p95 latency. With one service selected, the grey band is its normal range, dots mark days outside it, and a dashed line marks where a run of unusual days began. "Show data table" lists the exact values.',
  },
  {
    target: 'insights',
    title: 'What needs attention',
    body: 'Each alert says what changed, by how much and since when. "How this was calculated" shows the rule. Click the service name to explore it.',
  },
  {
    target: 'table',
    title: 'All services',
    body: 'Search by name or region, and click a column header to sort. Click a row to open that service in the Service Explorer.',
  },
  {
    target: 'tour-button',
    title: 'Share or replay',
    body: 'The address bar always holds your current filters, so copy the link to share the exact view. Open this tour again any time from here.',
  },
];

const STORAGE_KEY = 'northstar.tour.v1';

/** True once the tour was finished or skipped. If storage is blocked, assume seen rather than show it on every visit. */
export function tourSeen(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'done';
  } catch {
    return true;
  }
}

function markTourSeen() {
  try {
    localStorage.setItem(STORAGE_KEY, 'done');
  } catch {
    // Storage blocked: nothing to remember it in.
  }
}

/** The target as laid out on screen: the sidebar and the mobile nav share a name, and only one is visible. */
const findTarget = (name: string | undefined) =>
  name
    ? [...document.querySelectorAll(`[data-tour="${name}"]`)].find((el) => el.getClientRects().length > 0)
    : undefined;

const GAP = 12;
const PAD = 6;

export function Tour({ steps = TOUR_STEPS, onClose }: { steps?: TourStep[]; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const step = steps[index]!;
  const last = index === steps.length - 1;
  const rootRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();

  const close = useCallback(() => {
    markTourSeen();
    onClose();
  }, [onClose]);
  const next = useCallback(() => (last ? close() : setIndex((i) => i + 1)), [last, close]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  /** Puts the spotlight over the target and the card next to it. Glides there on a step change. */
  const place = useCallback(
    (glide: boolean) => {
      const spot = spotRef.current;
      const card = cardRef.current;
      if (!spot || !card) return;
      const [vw, vh] = [window.innerWidth, window.innerHeight];
      const target = findTarget(step.target);
      const r = target?.getBoundingClientRect();
      const box = r
        ? { left: r.left - PAD, top: r.top - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 }
        : { left: vw / 2, top: vh / 2, width: 0, height: 0 };
      const [cw, ch] = [card.offsetWidth, card.offsetHeight];
      const below = vh - (box.top + box.height);
      const top = !r
        ? (vh - ch) / 2
        : below >= ch + GAP * 2
          ? box.top + box.height + GAP
          : box.top >= ch + GAP * 2
            ? box.top - ch - GAP
            : vh - ch - GAP; // Target fills the screen: keep the card at the bottom edge.
      const left = !r ? (vw - cw) / 2 : Math.min(Math.max(box.left, GAP), vw - cw - GAP);

      gsap.set(card, { top, left });
      if (glide && prefersMotion()) {
        gsap.to(spot, { ...box, duration: 0.45, ease: 'power3.inOut', overwrite: true });
        // Opacity, not autoAlpha: a hidden card would refuse the focus moved to it below.
        gsap.fromTo(card, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.3, delay: 0.15, overwrite: true });
      } else {
        gsap.set(spot, box);
      }
    },
    [step],
  );

  // On each step: bring the target into view, then move the spotlight and focus the main button.
  useLayoutEffect(() => {
    const target = findTarget(step.target);
    if (target) {
      const header = document.querySelector('header');
      const stickyHeader = header && getComputedStyle(header).position === 'sticky';
      if (!(stickyHeader && header.contains(target))) {
        const offset = (stickyHeader ? header.getBoundingClientRect().bottom : 0) + 16;
        const r = target.getBoundingClientRect();
        const room = window.innerHeight - offset - 16;
        if (r.top < offset || r.bottom > window.innerHeight - 16) {
          const centre = r.height < room ? (room - r.height) / 2 : 0;
          window.scrollTo({ top: r.top + window.scrollY - offset - centre, behavior: 'instant' });
        }
      }
    }
    place(true);
    nextRef.current?.focus({ preventScroll: true });
  }, [step, place]);

  // Follow the page when it scrolls, resizes, or reflows (e.g. the chart finishing loading).
  useEffect(() => {
    const follow = () => place(false);
    window.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('resize', follow);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    observer?.observe(document.body);
    return () => {
      window.removeEventListener('scroll', follow);
      window.removeEventListener('resize', follow);
      observer?.disconnect();
    };
  }, [place]);

  // Esc skips, arrows step; Tab stays inside the card while the rest of the page is covered.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') back();
      else if (e.key === 'Tab') {
        const buttons = [...(cardRef.current?.querySelectorAll('button') ?? [])];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const to = (at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        e.preventDefault();
        buttons[to]?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, next, back]);

  // useGSAP reverts on cleanup, so a double-run mount (StrictMode) can't leave the overlay half faded.
  useGSAP(
    () => {
      if (prefersMotion()) gsap.from(rootRef.current, { opacity: 0, duration: 0.3 });
    },
    { scope: rootRef },
  );

  return (
    // The full-screen layer blocks clicks on the page underneath while the tour is open.
    <div ref={rootRef} className="fixed inset-0 z-60">
      <div
        ref={spotRef}
        aria-hidden
        className="ring-brand pointer-events-none fixed rounded-lg ring-2 shadow-[0_0_0_9999px_rgb(15_42_68/0.5)]"
      />
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="bg-card text-card-foreground fixed w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border p-4 shadow-lg"
      >
        <div className="text-muted-foreground flex items-center justify-between text-xs font-medium tabular">
          <span>
            Step {index + 1} of {steps.length}
          </span>
          <span aria-hidden className="bg-muted h-1 w-24 overflow-hidden rounded-full">
            <span
              className="bg-brand block h-full rounded-full transition-[width] duration-300"
              style={{ width: `${((index + 1) / steps.length) * 100}%` }}
            />
          </span>
        </div>
        <h2 id={titleId} className="text-foreground mt-2 text-base font-semibold">
          {step.title}
        </h2>
        <p id={bodyId} className="text-muted-foreground mt-1 text-sm leading-relaxed">
          {step.body}
        </p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={close}>
            Skip tour
          </Button>
          <div className="flex gap-2">
            {index > 0 && (
              <Button variant="outline" size="sm" onClick={back}>
                Back
              </Button>
            )}
            <Button ref={nextRef} size="sm" onClick={next}>
              {last ? 'Finish' : 'Next'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
