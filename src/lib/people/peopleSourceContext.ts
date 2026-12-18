/**
 * Normalized source context for People decks — derived from candidate rows only.
 * Zero network I/O. Keyed by source_post_id for reuse across candidates.
 *
 * Freshness contract (Phase 2M):
 * - Structural incremental maps use a calendar-day `freshnessBucket` (occurrence
 *   identity + day labels). Do not put minute ticks in that fingerprint.
 * - Intra-day relative wording ("in Xm", "Happening now") is applied via
 *   `applyPeopleSourceContextRelativeLabels` from prepared occurrence fields.
 * - One shared surface clock drives minute remaps; no per-card timers.
 */

import { discoveryCalendarTimeZone } from "../timeZones";
import { getMatchedOccurrenceDayKey } from "../homeMatchedOccurrence";
import type { PairUpCandidate } from "./types";
import {
  calendarDayKey,
  formatPreparedPostScheduleLabel,
  preparePostScheduleLabel,
  resolveViewerTimeZone,
  type PostScheduleLabelKind,
  type PreparedPostScheduleLabel,
} from "../postScheduleLabel";

/** Prepared occurrence fields for cheap relative remap (no re-resolution). */
export type PeopleSchedulePrep = {
  timeZone: string;
  relativeToday: boolean;
  baseLabel: string;
  baseKind: PostScheduleLabelKind;
  baseHighlight: boolean;
  occurrenceDayKey: string | null;
  dayOffset: number;
  startInstantMs: number | null;
  futureClockSuffix: string | null;
};

export type PeopleSourceContext = {
  source_post_id: string;
  source_type: "hangout" | "experience" | null;
  caption: string;
  scheduleLabel: string;
  /** Semantic kind for schedule chip colors — from getPostScheduleLabel. */
  scheduleLabelKind: PostScheduleLabelKind | null;
  source_created_at: string | null;
  source_selected_dates: string[] | null;
  source_is_recurring: boolean | null;
  source_recurrence_days: string[] | null;
  /** Occurrence prep; null when no schedule label was produced. */
  schedulePrep: PeopleSchedulePrep | null;
};

const DEFAULT_CAPTION = "P2P plan";

/** Inclusive Addis occurrence window from the active People date filter. */
export type PeopleOccurrenceWindow = {
  occursFrom: string;
  occursTo: string;
};

type PeopleScheduleRow = {
  source_type: "hangout" | "experience" | null;
  source_created_at: string | null;
  source_selected_dates: string[] | null;
  source_is_recurring: boolean | null;
  source_recurrence_days: string[] | null;
};

export type PeopleSourceContextRow = Pick<
  PairUpCandidate,
  | "source_post_id"
  | "source_type"
  | "source_caption"
  | "source_created_at"
  | "source_selected_dates"
  | "source_is_recurring"
  | "source_recurrence_days"
>;

/** Options for incremental map builds. Never mutates `previous` / fingerprints. */
export type PeopleSourceContextMapBuildOptions = {
  previous?: ReadonlyMap<string, PeopleSourceContext>;
  /** Fingerprints from the prior build (same keys as `previous`). */
  previousFingerprints?: ReadonlyMap<string, string>;
  /** Wall clock for relative labels; default `new Date()`. */
  now?: Date;
  /**
   * Explicit IANA zone for the open (no-window) path. Windowed labels always
   * use HOME_EVENT_TIMEZONE. Default: viewer device zone.
   */
  timeZone?: string;
  /**
   * Structural freshness (calendar day). If omitted, derived from `now` via
   * `peopleSourceContextCalendarDayBucket`. Do not pass a minute bucket here.
   */
  freshnessBucket?: string;
};

export type PeopleSourceContextMapBuildResult = {
  map: Map<string, PeopleSourceContext>;
  fingerprints: Map<string, string>;
  reused: number;
  computed: number;
  freshnessBucket: string;
  timeZone: string;
};

let peopleSourceContextPrepareCount = 0;

/** @internal Vitest — occurrence prepare invocations (not relative remap). */
export function __getPeopleSourceContextPrepareCountForTests(): number {
  return peopleSourceContextPrepareCount;
}

/** @internal Vitest */
export function __resetPeopleSourceContextPrepareCountForTests(): void {
  peopleSourceContextPrepareCount = 0;
}

function preparedToPeopleSchedulePrep(
  prepared: PreparedPostScheduleLabel
): PeopleSchedulePrep {
  return {
    timeZone: prepared.timeZone,
    relativeToday: prepared.relativeToday,
    baseLabel: prepared.base.label,
    baseKind: prepared.base.kind,
    baseHighlight: prepared.base.highlight,
    occurrenceDayKey: prepared.occurrenceDayKey,
    dayOffset: prepared.dayOffset,
    startInstantMs: prepared.startInstantMs,
    futureClockSuffix: prepared.futureClockSuffix,
  };
}

function peopleSchedulePrepToPrepared(
  prep: PeopleSchedulePrep
): PreparedPostScheduleLabel {
  return {
    timeZone: prep.timeZone,
    base: {
      label: prep.baseLabel,
      kind: prep.baseKind,
      highlight: prep.baseHighlight,
    },
    occurrenceDayKey: prep.occurrenceDayKey,
    dayOffset: prep.dayOffset,
    startInstantMs: prep.startInstantMs,
    futureClockSuffix: prep.futureClockSuffix,
    relativeToday: prep.relativeToday,
  };
}

function formatFromPeopleSchedulePrep(
  prep: PeopleSchedulePrep,
  now: Date
): { label: string; kind: PostScheduleLabelKind | null } {
  const result = formatPreparedPostScheduleLabel(
    peopleSchedulePrepToPrepared(prep),
    now
  );
  return { label: result.label, kind: result.kind };
}

/**
 * Label for the earliest occurrence inside the active filter.
 * A null window keeps the soonest-upcoming label.
 * An active window with no matching occurrence returns null — no invented day.
 */
export function peopleScheduleForOccurrenceWindow(
  row: PeopleScheduleRow,
  window: PeopleOccurrenceWindow | null | undefined,
  now?: Date,
  timeZone?: string
): { label: string; kind: PostScheduleLabelKind | null } | null {
  const prepared = preparePeopleScheduleForOccurrenceWindow(
    row,
    window,
    now,
    timeZone
  );
  if (!prepared) return null;
  const formatted = formatPreparedPostScheduleLabel(
    peopleSchedulePrepToPrepared(prepared),
    now ?? new Date()
  );
  return { label: formatted.label, kind: formatted.kind };
}

/** Expensive prepare path used by normalize / incremental compute. */
export function preparePeopleScheduleForOccurrenceWindow(
  row: PeopleScheduleRow,
  window: PeopleOccurrenceWindow | null | undefined,
  now?: Date,
  timeZone?: string
): PeopleSchedulePrep | null {
  const type = row.source_type;
  const createdAt = row.source_created_at;
  if (!type || !createdAt) return null;

  peopleSourceContextPrepareCount += 1;
  const wall = now ?? new Date();
  const occursFrom = window?.occursFrom?.trim() || "";
  const occursTo = window?.occursTo?.trim() || "";
  if (occursFrom && occursTo) {
    const matchedOccurrenceDayKey = getMatchedOccurrenceDayKey(
      {
        selected_dates: row.source_selected_dates,
        is_recurring: row.source_is_recurring,
        recurrence_days: row.source_recurrence_days,
      },
      {
        occursFrom,
        occursTo,
        occursTz: discoveryCalendarTimeZone(),
      }
    );
    if (!matchedOccurrenceDayKey) return null;
    const prepared = preparePostScheduleLabel({
      type,
      createdAt,
      selectedDates: row.source_selected_dates,
      isRecurring: row.source_is_recurring,
      recurrenceDays: row.source_recurrence_days,
      now: wall,
      timeZone: discoveryCalendarTimeZone(),
      matchedOccurrenceDayKey,
    });
    return preparedToPeopleSchedulePrep(prepared);
  }

  const prepared = preparePostScheduleLabel({
    type,
    createdAt,
    selectedDates: row.source_selected_dates,
    isRecurring: row.source_is_recurring,
    recurrenceDays: row.source_recurrence_days,
    now: wall,
    timeZone: resolveViewerTimeZone(timeZone),
  });
  return preparedToPeopleSchedulePrep(prepared);
}

/** Build one normalized source entry from a candidate row (no fetch). */
export function normalizePeopleSourceContext(
  row: PeopleSourceContextRow,
  window?: PeopleOccurrenceWindow | null,
  now?: Date,
  timeZone?: string
): PeopleSourceContext {
  const type = row.source_type;
  const createdAt = row.source_created_at;
  const wall = now ?? new Date();
  const schedulePrep = preparePeopleScheduleForOccurrenceWindow(
    row,
    window,
    wall,
    timeZone
  );
  const schedule = schedulePrep
    ? formatFromPeopleSchedulePrep(schedulePrep, wall)
    : null;

  return {
    source_post_id: row.source_post_id,
    source_type: type,
    caption: row.source_caption?.trim() || DEFAULT_CAPTION,
    scheduleLabel: schedule?.label ?? "",
    scheduleLabelKind: schedule?.kind ?? null,
    source_created_at: createdAt,
    source_selected_dates: row.source_selected_dates,
    source_is_recurring: row.source_is_recurring,
    source_recurrence_days: row.source_recurrence_days,
    schedulePrep,
  };
}

function stableArrayKey(value: string[] | null | undefined): string {
  if (!value?.length) return "";
  return value.map((v) => String(v)).join(",");
}

/**
 * Minute-floor token for relative schedule remaps (shared surface clock).
 * Do not use as structural incremental fingerprint.
 */
export function peopleSourceContextFreshnessBucket(
  now: Date = new Date()
): string {
  return String(Math.floor(now.getTime() / 60_000));
}

/** Calendar-day structural bucket for incremental occurrence prep. */
export function peopleSourceContextCalendarDayBucket(
  now: Date,
  timeZone: string
): string {
  return calendarDayKey(now, timeZone);
}

/**
 * Effective IANA zone used for labels: Addis when a date-filter window is
 * active; otherwise viewer (or explicit) zone — matches schedule helpers.
 */
export function peopleSourceContextEffectiveTimeZone(
  window?: PeopleOccurrenceWindow | null,
  explicit?: string
): string {
  const occursFrom = window?.occursFrom?.trim() || "";
  const occursTo = window?.occursTo?.trim() || "";
  if (occursFrom && occursTo) return discoveryCalendarTimeZone();
  return resolveViewerTimeZone(explicit);
}

/**
 * Map lookup stays `source_post_id` (one context per source post in a list).
 * Fingerprint carries occurrence identity: schedule fields + window + matched
 * day (when windowed) + timezone + structural freshness bucket (calendar day).
 */
export function peopleSourceContextEntryFingerprint(
  row: PeopleSourceContextRow,
  window?: PeopleOccurrenceWindow | null,
  opts?: { freshnessBucket: string; timeZone: string }
): string {
  const occursFrom = window?.occursFrom?.trim() || "";
  const occursTo = window?.occursTo?.trim() || "";
  let matchedDay = "";
  if (occursFrom && occursTo) {
    matchedDay =
      getMatchedOccurrenceDayKey(
        {
          selected_dates: row.source_selected_dates,
          is_recurring: row.source_is_recurring,
          recurrence_days: row.source_recurrence_days,
        },
        {
          occursFrom,
          occursTo,
          occursTz: discoveryCalendarTimeZone(),
        }
      ) ?? "";
  }
  const freshness = opts?.freshnessBucket ?? "";
  const timeZone =
    opts?.timeZone ?? peopleSourceContextEffectiveTimeZone(window);
  return [
    row.source_post_id?.trim() ?? "",
    row.source_type ?? "",
    row.source_caption?.trim() ?? "",
    row.source_created_at ?? "",
    stableArrayKey(row.source_selected_dates),
    row.source_is_recurring === true
      ? "1"
      : row.source_is_recurring === false
        ? "0"
        : "",
    stableArrayKey(row.source_recurrence_days),
    occursFrom,
    occursTo,
    matchedDay,
    timeZone,
    freshness,
  ].join("|");
}

/**
 * Incremental map build. Pure: never mutates `previous` / `previousFingerprints`.
 * Reuses prior entries only when fingerprint matches; evicts ids absent from
 * `candidates`. Later duplicate `source_post_id` rows overwrite (existing rule).
 *
 * Reused entries keep prepared occurrence fields; callers must run
 * `applyPeopleSourceContextRelativeLabels` for current `now`.
 */
export function buildPeopleSourceContextMapIncremental(
  candidates: readonly PeopleSourceContextRow[],
  window?: PeopleOccurrenceWindow | null,
  options?: PeopleSourceContextMapBuildOptions
): PeopleSourceContextMapBuildResult {
  const now = options?.now ?? new Date();
  const timeZone = peopleSourceContextEffectiveTimeZone(
    window,
    options?.timeZone
  );
  const freshnessBucket =
    options?.freshnessBucket ??
    peopleSourceContextCalendarDayBucket(now, timeZone);
  const previous = options?.previous;
  const previousFingerprints = options?.previousFingerprints;

  const map = new Map<string, PeopleSourceContext>();
  const fingerprints = new Map<string, string>();
  let reused = 0;
  let computed = 0;

  for (const row of candidates) {
    const id = row.source_post_id?.trim();
    if (!id) continue;

    const fingerprint = peopleSourceContextEntryFingerprint(row, window, {
      freshnessBucket,
      timeZone,
    });
    const prior = previous?.get(id);
    const priorFp = previousFingerprints?.get(id);
    if (prior && priorFp === fingerprint) {
      map.set(id, prior);
      fingerprints.set(id, fingerprint);
      reused += 1;
      continue;
    }

    map.set(id, normalizePeopleSourceContext(row, window, now, timeZone));
    fingerprints.set(id, fingerprint);
    computed += 1;
  }

  return {
    map,
    fingerprints,
    reused,
    computed,
    freshnessBucket,
    timeZone,
  };
}

/**
 * Remap relative today labels from prepared occurrence fields only.
 * Preserves object identity when the label/kind are unchanged.
 * Does not run occurrence resolution or change fingerprints.
 */
export function applyPeopleSourceContextRelativeLabels(
  previous: ReadonlyMap<string, PeopleSourceContext>,
  now: Date = new Date()
): {
  map: Map<string, PeopleSourceContext>;
  changed: number;
  relativeCandidates: number;
} {
  const map = new Map<string, PeopleSourceContext>();
  let changed = 0;
  let relativeCandidates = 0;

  for (const [id, ctx] of previous) {
    const prep = ctx.schedulePrep;
    if (!prep?.relativeToday || prep.startInstantMs == null) {
      map.set(id, ctx);
      continue;
    }
    relativeCandidates += 1;
    const next = formatFromPeopleSchedulePrep(prep, now);
    if (
      next.label === ctx.scheduleLabel &&
      next.kind === ctx.scheduleLabelKind
    ) {
      map.set(id, ctx);
      continue;
    }
    map.set(id, {
      ...ctx,
      scheduleLabel: next.label,
      scheduleLabelKind: next.kind,
    });
    changed += 1;
  }

  return { map, changed, relativeCandidates };
}

/**
 * Derived map: later rows for the same source_post_id overwrite earlier ones
 * (fresher list data wins). No persistence beyond the caller’s useMemo lifetime.
 *
 * Full rebuild (no previous). Equivalent to incremental without reuse.
 */
export function buildPeopleSourceContextMap(
  candidates: readonly PeopleSourceContextRow[],
  window?: PeopleOccurrenceWindow | null
): Map<string, PeopleSourceContext> {
  return buildPeopleSourceContextMapIncremental(candidates, window).map;
}

export function getPeopleSourceContext(
  map: Map<string, PeopleSourceContext> | ReadonlyMap<string, PeopleSourceContext>,
  sourcePostId: string | null | undefined
): PeopleSourceContext | null {
  const id = sourcePostId?.trim();
  if (!id) return null;
  return map.get(id) ?? null;
}
