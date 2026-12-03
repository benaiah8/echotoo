/**
 * Shared People surface clock for Combined/Today schedule relative freshness.
 * One clock per active surface — not per card. Suspends when inactive or
 * document-hidden; refreshes immediately on resume.
 */
import { useEffect, useState } from "react";
import { calendarDayKey } from "../lib/postScheduleLabel";
import { peopleSourceContextFreshnessBucket } from "../lib/people/peopleSourceContext";

export type PeopleScheduleSurfaceClock = {
  nowMs: number;
  /** Minute-floor token for relative label remap deps. */
  minuteBucket: string;
  /** Calendar-day token for structural occurrence prep invalidation. */
  calendarDayBucket: string;
};

function readClock(timeZone: string, atMs: number = Date.now()): PeopleScheduleSurfaceClock {
  const now = new Date(atMs);
  return {
    nowMs: atMs,
    minuteBucket: peopleSourceContextFreshnessBucket(now),
    calendarDayBucket: calendarDayKey(now, timeZone),
  };
}

/**
 * Resume and minute ticks publish only when the label bucket changes.
 * A new `nowMs` inside the same minute would re-render every retained card.
 */
export function nextPeopleScheduleClock(
  previous: PeopleScheduleSurfaceClock,
  timeZone: string,
  atMs: number = Date.now()
): PeopleScheduleSurfaceClock {
  const next = readClock(timeZone, atMs);
  if (
    previous.minuteBucket === next.minuteBucket &&
    previous.calendarDayBucket === next.calendarDayBucket
  ) {
    return previous;
  }
  return next;
}

function msUntilNextMinute(fromMs: number = Date.now()): number {
  const elapsed = fromMs % 60_000;
  return elapsed === 0 ? 60_000 : 60_000 - elapsed;
}

/**
 * @param active - People surface visible (tab + segment). When false, no timers.
 * @param timeZone - IANA zone for calendar-day bucket (viewer or Addis window).
 */
export function usePeopleScheduleSurfaceClock(
  active: boolean,
  timeZone: string
): PeopleScheduleSurfaceClock {
  const [clock, setClock] = useState(() => readClock(timeZone));

  useEffect(() => {
    // Keep calendar-day bucket aligned if zone identity changes while mounted.
    setClock((prev) => nextPeopleScheduleClock(prev, timeZone));
  }, [timeZone]);

  useEffect(() => {
    if (!active) return;

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const clearTimers = () => {
      if (timeoutId != null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (intervalId != null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const tick = () => {
      setClock((prev) => nextPeopleScheduleClock(prev, timeZone));
    };

    const startAlignedMinuteTicks = () => {
      clearTimers();
      tick();
      timeoutId = setTimeout(() => {
        tick();
        intervalId = setInterval(tick, 60_000);
      }, msUntilNextMinute());
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        clearTimers();
        return;
      }
      startAlignedMinuteTicks();
    };

    if (document.visibilityState === "hidden") {
      // Stay suspended until foreground; still publish one resume snapshot when
      // becoming active while hidden so calendar-day can advance offline.
      tick();
    } else {
      startAlignedMinuteTicks();
    }

    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimers();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [active, timeZone]);

  return clock;
}
