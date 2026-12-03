/**
 * Discover v3 explicit-refresh variety.
 * Memory only. Does not write people_deck_seen or change the server cursor.
 */
import { pairUpPersonKey } from "./pairUpPersonKey";

export const DISCOVER_REFRESH_HISTORY_CYCLES = 3;
export const DISCOVER_REFRESH_HISTORY_KEYS = 12;

type PresentationHistory = {
  /** Creators presented since the last completed explicit refresh. */
  open: string[];
  /** Oldest completed cycle first. Empty cycles still occupy a slot. */
  closed: string[][];
};

const historyByUser = new Map<string, PresentationHistory>();

function blankHistory(): PresentationHistory {
  return { open: [], closed: [] };
}

function historyFor(userId: string): PresentationHistory {
  const uid = userId.trim();
  let history = historyByUser.get(uid);
  if (!history) {
    history = blankHistory();
    historyByUser.set(uid, history);
  }
  return history;
}

export function resetDiscoverRefreshPresentationForTests(): void {
  historyByUser.clear();
}

export function clearDiscoverRefreshPresentation(userId?: string | null): void {
  if (!userId) {
    historyByUser.clear();
    return;
  }
  historyByUser.delete(userId.trim());
}

/** A Discover card crossed the existing 55% visibility threshold. */
export function noteDiscoverCardPresented(userId: string, personKey: string): void {
  const uid = userId.trim();
  const key = personKey.trim();
  if (!uid || !key) return;
  const history = historyFor(uid);
  if (history.open.includes(key)) return;
  history.open.push(key);
  while (history.open.length > DISCOVER_REFRESH_HISTORY_KEYS) {
    history.open.shift();
  }
}

export function discoverRefreshRecentPersonKeys(userId: string): string[] {
  const history = historyByUser.get(userId.trim());
  if (!history) return [];
  return distinctInOrder(history.closed.flat());
}

function distinctInOrder(keys: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const key of keys) {
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/**
 * An explicit Discover refresh completed. Close the open cycle and keep the
 * last three cycles, then at most twelve distinct creators, dropping oldest.
 */
export function completeDiscoverRefreshPresentationCycle(userId: string): string[] {
  const uid = userId.trim();
  if (!uid) return [];
  const history = historyFor(uid);
  history.closed.push(history.open);
  history.open = [];
  while (history.closed.length > DISCOVER_REFRESH_HISTORY_CYCLES) {
    history.closed.shift();
  }
  const distinct = distinctInOrder(history.closed.flat());
  if (distinct.length > DISCOVER_REFRESH_HISTORY_KEYS) {
    const keep = new Set(distinct.slice(distinct.length - DISCOVER_REFRESH_HISTORY_KEYS));
    history.closed = history.closed.map((cycle) => cycle.filter((key) => keep.has(key)));
  }
  return discoverRefreshRecentPersonKeys(uid);
}

export function discoverPageHasReliableSeen(
  rows: readonly { is_seen?: boolean | null }[]
): boolean {
  return rows.every((row) => row.is_seen === true || row.is_seen === false);
}

function movePresentedBehind<T extends { profile_id?: string | null; creator_id: string }>(
  rows: readonly T[],
  recent: ReadonlySet<string>
): T[] {
  if (rows.length <= 1 || recent.size === 0) return [...rows];
  const fresh: T[] = [];
  const presented: T[] = [];
  for (const row of rows) {
    if (recent.has(pairUpPersonKey(row))) presented.push(row);
    else fresh.push(row);
  }
  if (fresh.length === 0 || presented.length === 0) return [...rows];
  return [...fresh, ...presented];
}

/**
 * Reorder one fetched page-zero set. Unknown is_seen keeps server order.
 * Unseen stays ahead of seen. Recent creators move only within their group.
 */
export function rotateDiscoverRefreshPage<
  T extends {
    is_seen?: boolean | null;
    profile_id?: string | null;
    creator_id: string;
  },
>(rows: readonly T[], recentPersonKeys: readonly string[]): T[] {
  if (rows.length <= 1 || !discoverPageHasReliableSeen(rows)) return [...rows];
  const recent = new Set(recentPersonKeys.filter((key) => key.trim()));
  if (recent.size === 0) return [...rows];
  const unseen = rows.filter((row) => row.is_seen === false);
  const seen = rows.filter((row) => row.is_seen === true);
  return [...movePresentedBehind(unseen, recent), ...movePresentedBehind(seen, recent)];
}

/** Close the presentation cycle, then rotate that refresh's page zero. */
export function rotateDiscoverExplicitRefreshPage<
  T extends {
    is_seen?: boolean | null;
    profile_id?: string | null;
    creator_id: string;
  },
>(userId: string, pageZero: readonly T[]): T[] {
  const recent = completeDiscoverRefreshPresentationCycle(userId);
  return rotateDiscoverRefreshPage(pageZero, recent);
}
