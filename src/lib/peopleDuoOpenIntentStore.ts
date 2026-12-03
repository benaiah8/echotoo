/**
 * One-shot intent: open People Space on the Duo tab after Event Duo join toast.
 * Consumed once by MatchDeckOverlay when the People tab is visible.
 */

type PeopleDuoOpenIntent = {
  requestedAt: number;
};

let intent: PeopleDuoOpenIntent | null = null;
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

export function subscribePeopleDuoOpenIntent(
  listener: () => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPeopleDuoOpenIntentEpoch(): number {
  return intent?.requestedAt ?? 0;
}

/** Queue Duo tab open; caller should navigate to Paths.people. */
export function requestPeopleDuoOpen(): void {
  intent = { requestedAt: Date.now() };
  emit();
}

/**
 * Read and clear. Returns true when a fresh intent existed (≤ 60s).
 */
export function consumePeopleDuoOpenIntent(): boolean {
  const next = intent;
  intent = null;
  if (!next) return false;
  if (Date.now() - next.requestedAt > 60_000) return false;
  emit();
  return true;
}

/** Test helper. */
export function __resetPeopleDuoOpenIntentForTests(): void {
  intent = null;
  emit();
}
