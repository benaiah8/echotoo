/**
 * One-shot intent: open People Space on the Groups tab after Feed overlay Discover.
 * Consumed once by MatchDeckOverlay when the People tab is visible.
 */

type PeopleGroupsOpenIntent = {
  requestedAt: number;
};

let intent: PeopleGroupsOpenIntent | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

export function subscribePeopleGroupsOpenIntent(
  listener: () => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPeopleGroupsOpenIntentEpoch(): number {
  return intent?.requestedAt ?? 0;
}

/** Queue Groups tab open; caller should navigate to Paths.people. */
export function requestPeopleGroupsOpen(): void {
  intent = { requestedAt: Date.now() };
  emit();
}

/**
 * Read and clear. Returns true when a fresh intent existed (≤ 60s).
 */
export function consumePeopleGroupsOpenIntent(): boolean {
  const next = intent;
  intent = null;
  if (!next) return false;
  if (Date.now() - next.requestedAt > 60_000) return false;
  emit();
  return true;
}

/** Test helper. */
export function __resetPeopleGroupsOpenIntentForTests(): void {
  intent = null;
  emit();
}
