/**
 * One timezone contract.
 * Event zone: the post place. Discovery zone: the selected browsing place.
 * Device zone: the phone. Legacy zone: Africa/Addis_Ababa. UTC: stored instants.
 * These are not interchangeable. Historical rows keep the legacy zone.
 */
import { HOME_EVENT_TIMEZONE } from "./homeFeedConstants";
import { getDiscoveryLocationState } from "./discoveryLocation";

export const LEGACY_TIME_ZONE = HOME_EVENT_TIMEZONE;

export type TimeZoneRole = "event" | "discovery" | "device" | "legacy" | "utc";

export type WallClock = {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
};

export type ZonedInstant = {
  utc: Date;
  kind: "unique" | "gap" | "overlap";
};

const weekdayFormat = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let format = weekdayFormat.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
    });
    weekdayFormat.set(timeZone, format);
  }
  return format;
}

function parts(instant: Date, timeZone: string): WallClock & { weekday: string } {
  const map: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(instant)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hours: Number(map.hour),
    minutes: Number(map.minute),
    weekday: map.weekday ?? "",
  };
}

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || LEGACY_TIME_ZONE;
}

/** Discovery calendar. Legacy identity stays on Africa/Addis_Ababa. */
export function discoveryCalendarTimeZone(): string {
  const zone = getDiscoveryLocationState().identity.timeZone;
  return zone && zone.trim() ? zone : LEGACY_TIME_ZONE;
}

export function eventTimeZone(stored: string | null | undefined): string {
  const zone = stored?.trim();
  return zone ? zone : LEGACY_TIME_ZONE;
}

function sameWall(clock: WallClock, wall: WallClock): boolean {
  return (
    clock.year === wall.year &&
    clock.month === wall.month &&
    clock.day === wall.day &&
    clock.hours === wall.hours &&
    clock.minutes === wall.minutes
  );
}

function utcFromWallGuess(wall: WallClock): number {
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hours, wall.minutes);
}

/**
 * Wall-clock time in an event timezone, stored as UTC.
 * A spring-forward gap moves forward to the first valid minute.
 * A fall-back overlap keeps the earlier instant.
 */
export function wallTimeToUtc(wall: WallClock, timeZone: string): ZonedInstant {
  let utc = utcFromWallGuess(wall);
  for (let i = 0; i < 4; i += 1) {
    const shown = parts(new Date(utc), timeZone);
    const shownUtc = utcFromWallGuess(shown);
    utc += utcFromWallGuess(wall) - shownUtc;
  }
  const resolved = parts(new Date(utc), timeZone);
  if (sameWall(resolved, wall)) {
    const earlier = new Date(utc - 60 * 60 * 1000);
    const later = new Date(utc + 60 * 60 * 1000);
    if (sameWall(parts(earlier, timeZone), wall)) {
      return { utc: earlier, kind: "overlap" };
    }
    if (sameWall(parts(later, timeZone), wall)) {
      return { utc: new Date(utc), kind: "overlap" };
    }
    return { utc: new Date(utc), kind: "unique" };
  }
  for (let step = 1; step <= 180; step += 1) {
    const candidate = new Date(utc + step * 60 * 1000);
    if (sameWall(parts(candidate, timeZone), wall)) {
      return { utc: candidate, kind: "gap" };
    }
  }
  const afterGap = new Date(utc + 60 * 60 * 1000);
  return { utc: afterGap, kind: "gap" };
}

export function calendarDayKey(instant: Date, timeZone: string): string {
  const clock = parts(instant, timeZone);
  const month = String(clock.month).padStart(2, "0");
  const day = String(clock.day).padStart(2, "0");
  return `${clock.year}-${month}-${day}`;
}

export function discoveryDayWindow(
  dayKey: string,
  discoveryTimeZone: string
): { start: Date; end: Date } {
  const [year, month, day] = dayKey.split("-").map(Number);
  const start = wallTimeToUtc(
    { year, month, day, hours: 0, minutes: 0 },
    discoveryTimeZone
  ).utc;
  const end = wallTimeToUtc(
    { year, month, day: day + 1, hours: 0, minutes: 0 },
    discoveryTimeZone
  ).utc;
  return { start, end };
}

/** The event instant is absolute. The day window belongs to the discovery zone. */
export function instantMatchesDiscoveryDay(
  instant: Date,
  dayKey: string,
  discoveryTimeZone: string
): boolean {
  const window = discoveryDayWindow(dayKey, discoveryTimeZone);
  return instant >= window.start && instant < window.end;
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/** Next weekly clock time in the event zone. DST changes the UTC offset, not the local hour. */
export function nextWeeklyLocalInstant(
  from: Date,
  timeZone: string,
  weekday: number,
  hours: number,
  minutes: number
): Date {
  const start = parts(from, timeZone);
  for (let offset = 0; offset < 14; offset += 1) {
    const day = wallTimeToUtc(
      {
        year: start.year,
        month: start.month,
        day: start.day + offset,
        hours,
        minutes,
      },
      timeZone
    );
    const shown = parts(day.utc, timeZone);
    if (WEEKDAY_INDEX[shown.weekday] !== weekday) continue;
    if (day.utc.getTime() < from.getTime()) continue;
    return day.utc;
  }
  return from;
}

export function friendlyTimeZoneName(timeZone: string): string {
  try {
    const name = new Intl.DateTimeFormat("en", {
      timeZone,
      timeZoneName: "longGeneric",
    })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;
    if (name && !name.includes("/")) return name;
  } catch {
    // An unknown zone keeps a readable fallback.
  }
  return timeZone.split("_").join(" ");
}

export function timeZoneClarification(
  eventZone: string,
  discoveryZone: string
): string | null {
  if (eventZone === discoveryZone) return null;
  return `Times are ${friendlyTimeZoneName(eventZone)}`;
}

/** Local clock in the content city, plus whether that zone moves for daylight saving. */
export function contentCityClockLine(timeZone: string, now = new Date()): string {
  const wall = parts(now, timeZone);
  const clock = `${String(wall.hours).padStart(2, "0")}:${String(wall.minutes).padStart(2, "0")}`;
  const winter = wallTimeToUtc(
    { year: wall.year, month: 1, day: 15, hours: 12, minutes: 0 },
    timeZone
  );
  const summer = wallTimeToUtc(
    { year: wall.year, month: 7, day: 15, hours: 12, minutes: 0 },
    timeZone
  );
  const winterOffset = Date.UTC(wall.year, 0, 15, 12, 0) - winter.utc.getTime();
  const summerOffset = Date.UTC(wall.year, 6, 15, 12, 0) - summer.utc.getTime();
  const saving =
    winterOffset === summerOffset
      ? "This timezone does not change its clock for daylight saving."
      : "This timezone changes its clock for daylight saving.";
  return `${clock} ${friendlyTimeZoneName(timeZone)}. ${saving}`;
}

export function scheduleAdjustmentNote(wall: WallClock, timeZone: string): string | null {
  const zoned = wallTimeToUtc(wall, timeZone);
  if (zoned.kind !== "gap") return null;
  const shown = parts(zoned.utc, timeZone);
  const minute = String(shown.minutes).padStart(2, "0");
  return `${wall.hours}:${String(wall.minutes).padStart(2, "0")} does not exist in ${friendlyTimeZoneName(timeZone)}. It moves to ${shown.hours}:${minute}.`;
}
