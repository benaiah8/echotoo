/**
 * Shared human-friendly schedule / posted-time labels for feed surfaces.
 * Viewer-local calendar (device timezone by default).
 */

import { CREATE_FLOW_WEEKDAYS } from "./createFlowScheduleConstants";
import {
  formatCreateFlowStartTimeCompact,
  normalizeCreateFlowStartTime,
  type CreateFlowStartTime,
} from "./createFlowStartTime";
import { timeZoneClarification } from "./timeZones";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** JS getDay() 0=Sun … 6=Sat → recurrence codes aligned with RPC / create flow */
const JS_DAY_TO_RECURRENCE_CODE = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

const RECURRENCE_CODE_TO_WEEKDAY: Record<string, string> = {
  MO: "Monday",
  TU: "Tuesday",
  WE: "Wednesday",
  TH: "Thursday",
  FR: "Friday",
  SA: "Saturday",
  SU: "Sunday",
};

export type PostScheduleLabelKind =
  | "today"
  | "tomorrow"
  | "next_weekday"
  | "in_days"
  | "posted_ago"
  | "passed";

export type PostScheduleLabelInput = {
  type: "hangout" | "experience";
  createdAt: string;
  selectedDates?: string[] | null;
  isRecurring?: boolean | null;
  recurrenceDays?: string[] | null;
  now?: Date;
  timeZone?: string;
  /**
   * Home date-filter matched Addis YYYY-MM-DD. When set, the label uses this
   * day instead of the nearest upcoming occurrence.
   */
  matchedOccurrenceDayKey?: string | null;
  /** When this differs from timeZone, the label names the event zone. */
  eventTimeZone?: string | null;
};

export type PostScheduleLabelResult = {
  label: string;
  kind: PostScheduleLabelKind;
  /** Today / Tomorrow — matches existing Post & Hangout highlight styling */
  highlight: boolean;
};

export function isPostScheduleLabelDebugEnabled(): boolean {
  return (
    import.meta.env.DEV &&
    typeof localStorage !== "undefined" &&
    localStorage.getItem("DEBUG_POST_SCHEDULE_LABEL") === "1"
  );
}

function logPostScheduleLabel(payload: Record<string, unknown>): void {
  if (!isPostScheduleLabelDebugEnabled()) return;
  console.log("[PostScheduleLabel]", payload);
}

/**
 * Bounded Intl.DateTimeFormat reuse (Phase 2J).
 * Keyed by kind + timeZone. LRU eviction. Does not change label semantics.
 * Invalid timezones still throw on construction (uncached).
 */
const POST_SCHEDULE_FORMATTER_CACHE_LIMIT = 48;

type PostScheduleFormatterKind =
  | "resolvedTz"
  | "calendarDay"
  | "weekdayShort"
  | "clockH23";

const postScheduleFormatterCache = new Map<string, Intl.DateTimeFormat>();
let postScheduleFormatterConstructionCount = 0;

function postScheduleFormatterCacheKey(
  kind: PostScheduleFormatterKind,
  timeZone: string
): string {
  return `${kind}|${timeZone}`;
}

function createPostScheduleFormatter(
  kind: PostScheduleFormatterKind,
  timeZone: string
): Intl.DateTimeFormat {
  switch (kind) {
    case "resolvedTz":
      return new Intl.DateTimeFormat();
    case "calendarDay":
      return new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
    case "weekdayShort":
      return new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
      });
    case "clockH23":
      return new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      });
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function getCachedPostScheduleFormatter(
  kind: PostScheduleFormatterKind,
  timeZone: string
): Intl.DateTimeFormat {
  const key = postScheduleFormatterCacheKey(kind, timeZone);
  const hit = postScheduleFormatterCache.get(key);
  if (hit) {
    // Refresh LRU insertion order.
    postScheduleFormatterCache.delete(key);
    postScheduleFormatterCache.set(key, hit);
    return hit;
  }
  const created = createPostScheduleFormatter(kind, timeZone);
  postScheduleFormatterConstructionCount += 1;
  if (postScheduleFormatterCache.size >= POST_SCHEDULE_FORMATTER_CACHE_LIMIT) {
    const oldest = postScheduleFormatterCache.keys().next().value;
    if (oldest != null) postScheduleFormatterCache.delete(oldest);
  }
  postScheduleFormatterCache.set(key, created);
  return created;
}

/** @internal Vitest / manual benchmark */
export function __getPostScheduleFormatterConstructionCountForTests(): number {
  return postScheduleFormatterConstructionCount;
}

/** @internal Vitest */
export function __getPostScheduleFormatterCacheSizeForTests(): number {
  return postScheduleFormatterCache.size;
}

/** @internal Vitest */
export function __resetPostScheduleFormatterCacheForTests(): void {
  postScheduleFormatterCache.clear();
  postScheduleFormatterConstructionCount = 0;
}

/** Viewer-local IANA timezone (device default when omitted). */
export function resolveViewerTimeZone(explicit?: string): string {
  if (explicit) return explicit;
  try {
    return (
      getCachedPostScheduleFormatter("resolvedTz", "").resolvedOptions()
        .timeZone || "UTC"
    );
  } catch {
    return "UTC";
  }
}

function resolveTimeZone(explicit?: string): string {
  return resolveViewerTimeZone(explicit);
}

/** Calendar YYYY-MM-DD in `timeZone` for instant `d`. */
export function calendarDayKey(d: Date, timeZone: string): string {
  const parts = getCachedPostScheduleFormatter(
    "calendarDay",
    timeZone
  ).formatToParts(d);
  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;
  if (!year || !month || !day) return "";
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function parseCalendarDayKey(key: string, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const utcNoon = Date.UTC(y, mo, d, 12, 0, 0);
  const probe = new Date(utcNoon);
  const back = calendarDayKey(probe, timeZone);
  if (back === key) return probe;
  for (let h = 0; h < 24; h++) {
    const t = new Date(Date.UTC(y, mo, d, h, 0, 0));
    if (calendarDayKey(t, timeZone) === key) return t;
  }
  return probe;
}

export function addCalendarDays(
  anchor: Date,
  deltaDays: number,
  timeZone: string
): Date {
  const key = calendarDayKey(anchor, timeZone);
  const base = parseCalendarDayKey(key, timeZone);
  if (!base) {
    const f = new Date(anchor);
    f.setDate(f.getDate() + deltaDays);
    return f;
  }
  const next = new Date(base.getTime() + deltaDays * MS_PER_DAY);
  return parseCalendarDayKey(calendarDayKey(next, timeZone), timeZone) ?? next;
}

function dayOffset(fromKey: string, toKey: string, timeZone: string): number {
  const from = parseCalendarDayKey(fromKey, timeZone);
  const to = parseCalendarDayKey(toKey, timeZone);
  if (!from || !to) return 0;
  return Math.round((to.getTime() - from.getTime()) / MS_PER_DAY);
}

export function normalizeRecurrenceCodes(
  codes: string[] | null | undefined
): string[] {
  if (!codes?.length) return [];
  const allowed = new Set(CREATE_FLOW_WEEKDAYS.map((d) => d.code));
  return [...new Set(codes.map((c) => String(c).trim().toUpperCase()))].filter(
    (c) => allowed.has(c)
  );
}

function recurrenceCodeForCalendarDay(day: Date, timeZone: string): string {
  const key = calendarDayKey(day, timeZone);
  const parsed = parseCalendarDayKey(key, timeZone);
  const dow = (parsed ?? day).getDay();
  return JS_DAY_TO_RECURRENCE_CODE[dow] ?? "SU";
}

/** Days until next matching recurrence (0 = today). Returns -1 when exhausted. */
export function daysUntilNextRecurrence(
  recurrenceDays: string[],
  from: Date,
  timeZone: string
): number {
  const codes = new Set(recurrenceDays);
  const todayKey = calendarDayKey(from, timeZone);
  for (let offset = 0; offset < 370; offset++) {
    const probe = addCalendarDays(from, offset, timeZone);
    if (codes.has(recurrenceCodeForCalendarDay(probe, timeZone))) {
      return dayOffset(todayKey, calendarDayKey(probe, timeZone), timeZone);
    }
  }
  return -1;
}

/** Selected-date calendar keys on or after today's local day, sorted ascending. */
export function upcomingSelectedDateKeys(
  selectedDates: string[],
  from: Date,
  timeZone: string
): string[] {
  const todayKey = calendarDayKey(from, timeZone);
  const keys = new Set<string>();
  for (const raw of selectedDates) {
    const trimmed = String(raw).trim();
    if (!trimmed) continue;
    const instant = new Date(trimmed);
    if (Number.isNaN(instant.getTime())) continue;
    const key = calendarDayKey(instant, timeZone);
    if (key >= todayKey) keys.add(key);
  }
  return [...keys].sort();
}

/** Viewer-local weekday index: 0=Sun … 6=Sat (matches JS getDay). */
function weekdayIndexInTimeZone(day: Date, timeZone: string): number {
  const short = getCachedPostScheduleFormatter(
    "weekdayShort",
    timeZone
  ).format(day);
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[short] ?? 0;
}

/** ISO-style calendar week start (Monday) for a YYYY-MM-DD key in `timeZone`. */
function calendarWeekStartKey(dayKey: string, timeZone: string): string {
  const anchor = parseCalendarDayKey(dayKey, timeZone);
  if (!anchor) return dayKey;
  const daysSinceMonday = (weekdayIndexInTimeZone(anchor, timeZone) + 6) % 7;
  const monday = addCalendarDays(anchor, -daysSinceMonday, timeZone);
  return calendarDayKey(monday, timeZone);
}

function isSameCalendarWeek(
  fromKey: string,
  toKey: string,
  timeZone: string
): boolean {
  return (
    calendarWeekStartKey(fromKey, timeZone) === calendarWeekStartKey(toKey, timeZone)
  );
}

function isImmediatelyNextCalendarWeek(
  fromKey: string,
  toKey: string,
  timeZone: string
): boolean {
  const fromWeekStart = calendarWeekStartKey(fromKey, timeZone);
  const fromWeekStartDate = parseCalendarDayKey(fromWeekStart, timeZone);
  if (!fromWeekStartDate) return false;
  const nextWeekStart = calendarDayKey(
    addCalendarDays(fromWeekStartDate, 7, timeZone),
    timeZone
  );
  return calendarWeekStartKey(toKey, timeZone) === nextWeekStart;
}

function labelForDayOffsetWithContext(
  offset: number,
  from: Date,
  timeZone: string
): PostScheduleLabelResult {
  if (offset === 0) {
    return { label: "Today", kind: "today", highlight: true };
  }
  if (offset === 1) {
    return { label: "Tomorrow", kind: "tomorrow", highlight: true };
  }

  const fromKey = calendarDayKey(from, timeZone);
  const probe = addCalendarDays(from, offset, timeZone);
  const targetKey = calendarDayKey(probe, timeZone);
  const code = recurrenceCodeForCalendarDay(probe, timeZone);
  const weekday = RECURRENCE_CODE_TO_WEEKDAY[code] ?? "day";

  if (isSameCalendarWeek(fromKey, targetKey, timeZone)) {
    return {
      label: `This ${weekday}`,
      kind: "next_weekday",
      highlight: false,
    };
  }

  if (isImmediatelyNextCalendarWeek(fromKey, targetKey, timeZone)) {
    return {
      label: `Next ${weekday}`,
      kind: "next_weekday",
      highlight: false,
    };
  }

  return {
    label: `in ${offset} days`,
    kind: "in_days",
    highlight: false,
  };
}

function clockPartsInTimeZone(
  instant: Date,
  timeZone: string
): { hour: number; minute: number; second: number } {
  const parts = getCachedPostScheduleFormatter(
    "clockH23",
    timeZone
  ).formatToParts(instant);
  return {
    hour: Number(parts.find((p) => p.type === "hour")?.value ?? 0),
    minute: Number(parts.find((p) => p.type === "minute")?.value ?? 0),
    second: Number(parts.find((p) => p.type === "second")?.value ?? 0),
  };
}

/** Explicit start time from a stored ISO instant in `timeZone` (midnight = date-only). */
function extractStartTimeFromInstant(
  instant: Date,
  timeZone: string
): CreateFlowStartTime | null {
  const { hour, minute, second } = clockPartsInTimeZone(instant, timeZone);
  if (hour === 0 && minute === 0 && second === 0) return null;
  return normalizeCreateFlowStartTime({ hours: hour, minutes: minute });
}

function extractStartTimeFromIso(
  raw: string,
  timeZone: string
): CreateFlowStartTime | null {
  const instant = new Date(String(raw).trim());
  if (Number.isNaN(instant.getTime())) return null;
  return extractStartTimeFromInstant(instant, timeZone);
}

/** Same window the legacy minute scan walks: [anchor−12h, anchor+36h]. */
const OCCURRENCE_SCAN_BEFORE_MIN = 12 * 60;
const OCCURRENCE_SCAN_AFTER_MIN = 36 * 60;

type OccurrenceResolutionStats = {
  constructiveProbes: number;
  scanProbes: number;
  fallbackCount: number;
};

let occurrenceResolutionStats: OccurrenceResolutionStats = {
  constructiveProbes: 0,
  scanProbes: 0,
  fallbackCount: 0,
};

/** @internal Vitest / benchmark */
export function __getOccurrenceResolutionStatsForTests(): OccurrenceResolutionStats {
  return { ...occurrenceResolutionStats };
}

/** @internal Vitest / benchmark */
export function __resetOccurrenceResolutionStatsForTests(): void {
  occurrenceResolutionStats = {
    constructiveProbes: 0,
    scanProbes: 0,
    fallbackCount: 0,
  };
}

function occurrenceWallMatches(
  probe: Date,
  dayKey: string,
  target: CreateFlowStartTime,
  timeZone: string
): boolean {
  if (calendarDayKey(probe, timeZone) !== dayKey) return false;
  const clock = clockPartsInTimeZone(probe, timeZone);
  return clock.hour === target.hours && clock.minute === target.minutes;
}

/**
 * UTC offset of `instant` in `timeZone`: wallClockAsUtcMs − instantMs.
 * Positive east of UTC (e.g. Addis ≈ +3h).
 */
function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const key = calendarDayKey(instant, timeZone);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return 0;
  const clock = clockPartsInTimeZone(instant, timeZone);
  const asUtc = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    clock.hour,
    clock.minute,
    clock.second
  );
  return asUtc - instant.getTime();
}

/**
 * Legacy exhaustive minute scan (Phase 2K reference / narrow fallback).
 * First match in ascending probe order — earlier UTC wins on DST overlaps.
 */
function occurrenceInstantForCalendarDayMinuteScan(
  dayKey: string,
  target: CreateFlowStartTime,
  timeZone: string,
  anchor: Date
): Date | null {
  for (
    let deltaMin = -OCCURRENCE_SCAN_BEFORE_MIN;
    deltaMin <= OCCURRENCE_SCAN_AFTER_MIN;
    deltaMin++
  ) {
    occurrenceResolutionStats.scanProbes += 1;
    const probe = new Date(anchor.getTime() + deltaMin * 60_000);
    if (occurrenceWallMatches(probe, dayKey, target, timeZone)) {
      return probe;
    }
  }
  return null;
}

type ConstructiveOccurrenceResult =
  | { status: "hit"; instant: Date }
  /** Wall time resolved, but outside the legacy scan window (scan would also miss). */
  | { status: "outside_window" }
  /** No verified candidate — DST gap or unresolved; caller may scan. */
  | { status: "unresolved" };

/**
 * Constructive local-wall → UTC guess with DST disambiguation.
 * Tries offsets sampled around the day so spring gaps fail verify and
 * fall-back overlaps yield both pre/post transition instants.
 */
function occurrenceInstantForCalendarDayConstructive(
  dayKey: string,
  target: CreateFlowStartTime,
  timeZone: string,
  anchor: Date
): ConstructiveOccurrenceResult {
  const parsed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  if (!parsed) return { status: "unresolved" };
  const y = Number(parsed[1]);
  const mo = Number(parsed[2]) - 1;
  const d = Number(parsed[3]);
  const desiredAsUtc = Date.UTC(y, mo, d, target.hours, target.minutes, 0);

  const windowLo =
    anchor.getTime() - OCCURRENCE_SCAN_BEFORE_MIN * 60_000;
  const windowHi =
    anchor.getTime() + OCCURRENCE_SCAN_AFTER_MIN * 60_000;

  const offsetSamplesMs = [
    0,
    -3 * 60 * 60 * 1000,
    3 * 60 * 60 * 1000,
    -12 * 60 * 60 * 1000,
    12 * 60 * 60 * 1000,
  ];

  const candidateMs = new Set<number>();
  for (const sample of offsetSamplesMs) {
    occurrenceResolutionStats.constructiveProbes += 1;
    const sampleInstant = new Date(anchor.getTime() + sample);
    let guess = desiredAsUtc - timeZoneOffsetMs(sampleInstant, timeZone);
    // One refine at the guessed instant (offset can flip across DST).
    occurrenceResolutionStats.constructiveProbes += 1;
    guess = desiredAsUtc - timeZoneOffsetMs(new Date(guess), timeZone);
    candidateMs.add(guess);
  }

  const inWindow: Date[] = [];
  let matchedOutside = false;
  for (const ms of candidateMs) {
    occurrenceResolutionStats.constructiveProbes += 1;
    const probe = new Date(ms);
    if (!occurrenceWallMatches(probe, dayKey, target, timeZone)) continue;
    if (ms >= windowLo && ms <= windowHi) inWindow.push(probe);
    else matchedOutside = true;
  }

  if (inWindow.length) {
    inWindow.sort((a, b) => a.getTime() - b.getTime());
    return { status: "hit", instant: inWindow[0]! };
  }
  if (matchedOutside) return { status: "outside_window" };
  return { status: "unresolved" };
}

function occurrenceInstantForCalendarDay(
  dayKey: string,
  time: CreateFlowStartTime,
  timeZone: string
): Date | null {
  const anchor = parseCalendarDayKey(dayKey, timeZone);
  if (!anchor) return null;
  const target = normalizeCreateFlowStartTime(time);

  const constructive = occurrenceInstantForCalendarDayConstructive(
    dayKey,
    target,
    timeZone,
    anchor
  );
  if (constructive.status === "hit") return constructive.instant;
  // Outside the legacy window ⇒ minute scan would also miss — skip fallback.
  if (constructive.status === "outside_window") return null;

  occurrenceResolutionStats.fallbackCount += 1;
  return occurrenceInstantForCalendarDayMinuteScan(
    dayKey,
    target,
    timeZone,
    anchor
  );
}

/** @internal Equivalence reference — always uses the legacy minute scan. */
export function __occurrenceInstantForCalendarDayMinuteScanForTests(
  dayKey: string,
  time: CreateFlowStartTime,
  timeZone: string
): Date | null {
  const anchor = parseCalendarDayKey(dayKey, timeZone);
  if (!anchor) return null;
  const target = normalizeCreateFlowStartTime(time);
  return occurrenceInstantForCalendarDayMinuteScan(
    dayKey,
    target,
    timeZone,
    anchor
  );
}

/** @internal Production path for equivalence / benchmarks. */
export function __occurrenceInstantForCalendarDayForTests(
  dayKey: string,
  time: CreateFlowStartTime,
  timeZone: string
): Date | null {
  return occurrenceInstantForCalendarDay(dayKey, time, timeZone);
}

/** Start time for the selected next occurrence (shared time across stamped dates). */
function resolveOccurrenceStartTime(
  selectedDates: string[] | null | undefined,
  occurrenceDayKey: string,
  timeZone: string
): CreateFlowStartTime | null {
  if (!selectedDates?.length) return null;

  for (const raw of selectedDates) {
    const instant = new Date(String(raw).trim());
    if (Number.isNaN(instant.getTime())) continue;
    if (calendarDayKey(instant, timeZone) !== occurrenceDayKey) continue;
    const explicit = extractStartTimeFromInstant(instant, timeZone);
    if (explicit) return explicit;
  }

  for (const raw of selectedDates) {
    const explicit = extractStartTimeFromIso(raw, timeZone);
    if (explicit) return explicit;
  }

  return null;
}

/**
 * Expensive occurrence resolution result + day-scoped base label.
 * Relative today wording is applied later via `formatPreparedPostScheduleLabel`
 * without re-resolving the occurrence instant.
 */
export type PreparedPostScheduleLabel = {
  timeZone: string;
  base: PostScheduleLabelResult;
  occurrenceDayKey: string | null;
  dayOffset: number;
  /** Resolved once; null when date-only or unresolved. */
  startInstantMs: number | null;
  /** `· 6 PM` style suffix for future days — stable within a calendar day. */
  futureClockSuffix: string | null;
  /** When true, `formatPreparedPostScheduleLabel` may change as `now` advances. */
  relativeToday: boolean;
};

function relativeTodayLabelFromStartMs(
  base: PostScheduleLabelResult,
  startInstantMs: number,
  now: Date
): PostScheduleLabelResult {
  const msUntil = startInstantMs - now.getTime();
  if (msUntil <= 60_000) {
    return { label: "Happening now", kind: "today", highlight: true };
  }
  if (now.getTime() >= startInstantMs) {
    return { label: "Happening now", kind: "today", highlight: true };
  }
  const minutesUntil = Math.floor(msUntil / 60_000);
  if (minutesUntil >= 60) {
    const hours = Math.floor(minutesUntil / 60);
    return { ...base, label: `${base.label} · in ${hours}h` };
  }
  return { ...base, label: `${base.label} · in ${minutesUntil}m` };
}

/** Apply inexpensive relative / clock wording from a prepared occurrence. */
export function formatPreparedPostScheduleLabel(
  prepared: PreparedPostScheduleLabel,
  now: Date = new Date()
): PostScheduleLabelResult {
  if (
    prepared.relativeToday &&
    prepared.startInstantMs != null &&
    prepared.occurrenceDayKey
  ) {
    const todayKey = calendarDayKey(now, prepared.timeZone);
    if (prepared.occurrenceDayKey === todayKey) {
      return relativeTodayLabelFromStartMs(
        prepared.base,
        prepared.startInstantMs,
        now
      );
    }
    // Midnight crossed without structural rebuild — fall back to base day label.
    return prepared.base;
  }
  if (prepared.futureClockSuffix) {
    return {
      ...prepared.base,
      label: `${prepared.base.label} · ${prepared.futureClockSuffix}`,
    };
  }
  return prepared.base;
}

function prepareHangoutEnrichment(
  base: PostScheduleLabelResult,
  offset: number,
  occurrenceDayKey: string,
  selectedDates: string[] | null | undefined,
  timeZone: string,
  now: Date
): PreparedPostScheduleLabel {
  const startTime = resolveOccurrenceStartTime(
    selectedDates,
    occurrenceDayKey,
    timeZone
  );
  if (!startTime) {
    return {
      timeZone,
      base,
      occurrenceDayKey,
      dayOffset: offset,
      startInstantMs: null,
      futureClockSuffix: null,
      relativeToday: false,
    };
  }

  const startInstant = occurrenceInstantForCalendarDay(
    occurrenceDayKey,
    startTime,
    timeZone
  );
  if (!startInstant) {
    return {
      timeZone,
      base,
      occurrenceDayKey,
      dayOffset: offset,
      startInstantMs: null,
      futureClockSuffix: null,
      relativeToday: false,
    };
  }

  const todayKey = calendarDayKey(now, timeZone);
  if (occurrenceDayKey === todayKey) {
    return {
      timeZone,
      base,
      occurrenceDayKey,
      dayOffset: offset,
      startInstantMs: startInstant.getTime(),
      futureClockSuffix: null,
      relativeToday: true,
    };
  }

  if (offset >= 1) {
    return {
      timeZone,
      base,
      occurrenceDayKey,
      dayOffset: offset,
      startInstantMs: startInstant.getTime(),
      futureClockSuffix: formatCreateFlowStartTimeCompact(startTime),
      relativeToday: false,
    };
  }

  return {
    timeZone,
    base,
    occurrenceDayKey,
    dayOffset: offset,
    startInstantMs: startInstant.getTime(),
    futureClockSuffix: null,
    relativeToday: false,
  };
}

function staticPrepared(
  result: PostScheduleLabelResult,
  timeZone: string
): PreparedPostScheduleLabel {
  return {
    timeZone,
    base: result,
    occurrenceDayKey: null,
    dayOffset: 0,
    startInstantMs: null,
    futureClockSuffix: null,
    relativeToday: false,
  };
}

/**
 * Resolve occurrence identity and day-scoped base label once.
 * Pair with `formatPreparedPostScheduleLabel` for `now`-dependent wording.
 */
export function preparePostScheduleLabel(
  input: PostScheduleLabelInput
): PreparedPostScheduleLabel {
  const now = input.now ?? new Date();
  const timeZone = resolveTimeZone(input.timeZone);
  const recurring =
    Boolean(input.isRecurring) ||
    normalizeRecurrenceCodes(input.recurrenceDays).length > 0;
  const recurrenceDays = normalizeRecurrenceCodes(input.recurrenceDays);
  const hasSchedule = hasAnyValidSelectedDate(input.selectedDates);

  const matchedDayKey = input.matchedOccurrenceDayKey?.trim() || null;
  if (matchedDayKey) {
    const todayKey = calendarDayKey(now, timeZone);
    const offset = dayOffset(todayKey, matchedDayKey, timeZone);
    const base = labelForDayOffsetWithContext(offset, now, timeZone);
    if (input.type === "hangout") {
      return prepareHangoutEnrichment(
        base,
        offset,
        matchedDayKey,
        input.selectedDates,
        timeZone,
        now
      );
    }
    return {
      timeZone,
      base,
      occurrenceDayKey: matchedDayKey,
      dayOffset: offset,
      startInstantMs: null,
      futureClockSuffix: null,
      relativeToday: false,
    };
  }

  if (input.type === "hangout" && recurring && recurrenceDays.length > 0) {
    const offset = daysUntilNextRecurrence(recurrenceDays, now, timeZone);
    if (offset >= 0) {
      const occurrenceDayKey = calendarDayKey(
        addCalendarDays(now, offset, timeZone),
        timeZone
      );
      const base = labelForDayOffsetWithContext(offset, now, timeZone);
      return prepareHangoutEnrichment(
        base,
        offset,
        occurrenceDayKey,
        input.selectedDates,
        timeZone,
        now
      );
    }
    if (hasSchedule) {
      const upcoming = upcomingSelectedDateKeys(
        input.selectedDates!,
        now,
        timeZone
      );
      if (upcoming.length > 0) {
        const todayKey = calendarDayKey(now, timeZone);
        const occurrenceDayKey = upcoming[0]!;
        const off = dayOffset(todayKey, occurrenceDayKey, timeZone);
        const base = labelForDayOffsetWithContext(off, now, timeZone);
        return prepareHangoutEnrichment(
          base,
          off,
          occurrenceDayKey,
          input.selectedDates,
          timeZone,
          now
        );
      }
      return staticPrepared(
        { label: "Event passed", kind: "passed", highlight: false },
        timeZone
      );
    }
    return staticPrepared(formatPostedAgo(input.createdAt, now, timeZone), timeZone);
  }

  if (hasSchedule) {
    const upcoming = upcomingSelectedDateKeys(input.selectedDates!, now, timeZone);
    if (upcoming.length > 0) {
      const todayKey = calendarDayKey(now, timeZone);
      const occurrenceDayKey = upcoming[0]!;
      const offset = dayOffset(todayKey, occurrenceDayKey, timeZone);
      const base = labelForDayOffsetWithContext(offset, now, timeZone);
      if (input.type === "hangout") {
        return prepareHangoutEnrichment(
          base,
          offset,
          occurrenceDayKey,
          input.selectedDates,
          timeZone,
          now
        );
      }
      return {
        timeZone,
        base,
        occurrenceDayKey,
        dayOffset: offset,
        startInstantMs: null,
        futureClockSuffix: null,
        relativeToday: false,
      };
    }
    if (input.type === "hangout") {
      return staticPrepared(
        { label: "Event passed", kind: "passed", highlight: false },
        timeZone
      );
    }
    return staticPrepared(formatPostedAgo(input.createdAt, now, timeZone), timeZone);
  }

  return staticPrepared(formatPostedAgo(input.createdAt, now, timeZone), timeZone);
}

function formatPostedAgo(createdAt: string, now: Date, timeZone: string): PostScheduleLabelResult {
  const createdKey = calendarDayKey(new Date(createdAt), timeZone);
  const todayKey = calendarDayKey(now, timeZone);
  const diff = dayOffset(createdKey, todayKey, timeZone);

  if (diff <= 0) {
    return { label: "posted today", kind: "posted_ago", highlight: false };
  }
  if (diff === 1) {
    return { label: "posted 1 day ago", kind: "posted_ago", highlight: false };
  }
  if (diff < 7) {
    return {
      label: `posted ${diff} days ago`,
      kind: "posted_ago",
      highlight: false,
    };
  }
  if (diff < 30) {
    return { label: "posted a week ago", kind: "posted_ago", highlight: false };
  }
  if (diff < 60) {
    return { label: "posted a month ago", kind: "posted_ago", highlight: false };
  }
  const months = Math.floor(diff / 30);
  if (months < 12) {
    return {
      label: `posted ${months} months ago`,
      kind: "posted_ago",
      highlight: false,
    };
  }
  return { label: "posted a year ago", kind: "posted_ago", highlight: false };
}

function hasAnyValidSelectedDate(selectedDates: string[] | null | undefined): boolean {
  if (!selectedDates?.length) return false;
  return selectedDates.some((raw) => {
    const t = new Date(String(raw).trim());
    return !Number.isNaN(t.getTime());
  });
}

/**
 * Primary label for feed cards (Post + Hangout rail).
 * Backward-compatible: prepare once, then format relative wording for `now`.
 */
export function getPostScheduleLabel(
  input: PostScheduleLabelInput
): PostScheduleLabelResult {
  const now = input.now ?? new Date();
  const discoveryZone = input.timeZone;
  const clockZone = input.eventTimeZone?.trim() || discoveryZone;
  const prepared = preparePostScheduleLabel({ ...input, now, timeZone: clockZone });
  const result = formatPreparedPostScheduleLabel(prepared, now);
  const recurring =
    Boolean(input.isRecurring) ||
    normalizeRecurrenceCodes(input.recurrenceDays).length > 0;
  logPostScheduleLabel({
    type: input.type,
    recurring,
    recurrenceDays: normalizeRecurrenceCodes(input.recurrenceDays),
    hasSchedule: hasAnyValidSelectedDate(input.selectedDates),
    matchedOccurrenceDayKey: input.matchedOccurrenceDayKey ?? null,
    label: result.label,
    kind: result.kind,
    highlight: result.highlight,
    timeZone: prepared.timeZone,
  });
  const note =
    input.eventTimeZone &&
    discoveryZone &&
    input.eventTimeZone !== discoveryZone
      ? timeZoneClarification(input.eventTimeZone, discoveryZone)
      : null;
  return note ? { ...result, label: `${result.label} · ${note}` } : result;
}

/**
 * Post Detail Schedule box status line — presentation aliases only.
 * Reuses getPostScheduleLabel occurrence logic; does not change feed wording.
 *
 * - "Today · in 5h" / "… · in 45m" → "Starts in 5h" / "Starts in 45m"
 * - "Happening now" → "Happening now"
 * - "Event passed" → "Event passed"
 * - date-only / posted-ago / weekday+clock labels → null (no invention)
 */
export function formatPostDetailScheduleStatus(
  result: PostScheduleLabelResult
): string | null {
  const label = result.label.trim();
  if (!label) return null;

  if (result.kind === "passed" || label === "Event passed") {
    return "Event passed";
  }
  if (label === "Happening now") {
    return "Happening now";
  }

  const relative = /(?:^|·\s*)in (\d+)(h|m)$/i.exec(label);
  if (relative) {
    return `Starts in ${relative[1]}${relative[2]}`;
  }

  return null;
}
