/**
 * City-level Home availability from the geographic candidate set.
 * Followed posts outside that set do not count as local.
 * A missing or filtered response does not describe the city.
 */
import { discoveryRequestScope } from "./discoveryRequest";

export type HomeLocalAvailability = {
  scope: string;
  localPostCount: number;
  localUpcomingEventCount: number;
  feedCount: number;
};

type AvailabilityState =
  | { status: "ready"; value: HomeLocalAvailability }
  | { status: "unavailable"; scope: string }
  | { status: "empty" };

let state: AvailabilityState = { status: "empty" };
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeHomeLocalAvailability(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getHomeLocalAvailabilityState(): AvailabilityState {
  return state;
}

export function resetHomeLocalAvailabilityForTests(): void {
  state = { status: "empty" };
}

/** Unfiltered default Home. Tag, date, type, search, and friends views are not a city total. */
export function isCityAvailabilityRequest(input: {
  offset: number;
  type?: string | null;
  tags?: readonly string[] | null;
  search?: string | null;
  friendsOnly?: boolean | null;
  occursOn?: string | null;
  occursFrom?: string | null;
  occursTo?: string | null;
  excludeTags?: readonly string[] | null;
  includeUntagged?: boolean | null;
}): boolean {
  return (
    input.offset === 0 &&
    !input.type &&
    !(input.tags && input.tags.length > 0) &&
    !(input.search && input.search.trim()) &&
    !input.friendsOnly &&
    !input.occursOn &&
    !input.occursFrom &&
    !input.occursTo &&
    !(input.excludeTags && input.excludeTags.length > 0) &&
    input.includeUntagged !== false
  );
}

function finiteCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

export function readHomeLocalAvailability(source: {
  local_post_count?: unknown;
  local_upcoming_event_count?: unknown;
  count?: unknown;
}): HomeLocalAvailability | null {
  const localPostCount = finiteCount(source.local_post_count);
  const localUpcomingEventCount = finiteCount(source.local_upcoming_event_count);
  const feedCount = finiteCount(source.count);
  if (localPostCount == null || localUpcomingEventCount == null || feedCount == null) {
    return null;
  }
  return {
    scope: "",
    localPostCount,
    localUpcomingEventCount,
    feedCount,
  };
}

export function noteHomeLocalAvailability(
  scope: string,
  source: {
    local_post_count?: unknown;
    local_upcoming_event_count?: unknown;
    count?: unknown;
  }
): void {
  if (discoveryRequestScope() !== scope) return;
  const parsed = readHomeLocalAvailability(source);
  if (!parsed) {
    state = { status: "unavailable", scope };
  } else {
    state = { status: "ready", value: { ...parsed, scope } };
  }
  emit();
}

export function noteHomeLocalAvailabilityFailure(scope: string): void {
  if (discoveryRequestScope() !== scope) return;
  state = { status: "unavailable", scope };
  emit();
}

export type HomeAvailabilityCopy = {
  kind: "quiet" | "no-events";
  title: string;
  body?: string;
};

export function homeAvailabilityMessage(input: {
  geographic: boolean;
  mode: "legacy" | "ethiopia" | "international" | "unset";
  filtered: boolean;
  closed: boolean;
  city: string;
  availability: AvailabilityState;
  scope: string;
}): HomeAvailabilityCopy | null {
  if (!input.geographic || input.filtered || input.closed) return null;
  if (input.mode !== "ethiopia" && input.mode !== "international") return null;
  if (input.availability.status !== "ready") return null;
  if (input.availability.value.scope !== input.scope) return null;
  const { localPostCount, localUpcomingEventCount, feedCount } = input.availability.value;
  if (feedCount <= 0) return null;
  const city = input.city.trim() || "this city";
  if (localPostCount === 0 && localUpcomingEventCount === 0) {
    return {
      kind: "quiet",
      title: `It's quiet in ${city}`,
      body: "No local posts or upcoming events yet. You're seeing posts from people you follow.",
    };
  }
  if (localPostCount > 0 && localUpcomingEventCount === 0) {
    return {
      kind: "no-events",
      title: `No upcoming events in ${city} yet.`,
    };
  }
  return null;
}
