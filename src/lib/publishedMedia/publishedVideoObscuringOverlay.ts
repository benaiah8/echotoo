/**
 * Tiny event-driven “chrome overlay obscures published video” signal.
 * Claim/release only on overlay open/close — no polling, IO, or DOM scans.
 */

export type PublishedVideoObscuringClaimId = number;

type Listener = () => void;

let nextClaimId = 1;
const claims = new Map<PublishedVideoObscuringClaimId, string>();
let obscured = false;
const listeners = new Set<Listener>();

function emitIfChanged(): void {
  const next = claims.size > 0;
  if (next === obscured) return;
  obscured = next;
  for (const fn of Array.from(listeners)) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

/** True while one or more Share/Rating (etc.) overlays hold a claim. */
export function isPublishedVideoObscuredByOverlay(): boolean {
  return obscured;
}

export function subscribePublishedVideoObscuringOverlay(
  listener: Listener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Register an obscuring overlay. Pass the returned id to release.
 * Overlapping claims are safe; StrictMode remount releases then reclaims.
 */
export function claimPublishedVideoObscuringOverlay(
  source: string,
): PublishedVideoObscuringClaimId {
  const id = nextClaimId++;
  claims.set(id, source);
  emitIfChanged();
  return id;
}

export function releasePublishedVideoObscuringOverlay(
  claimId: PublishedVideoObscuringClaimId | null | undefined,
): void {
  if (claimId == null) return;
  if (!claims.delete(claimId)) return;
  emitIfChanged();
}

/** @internal tests only */
export function __resetPublishedVideoObscuringOverlayForTests(): void {
  claims.clear();
  obscured = false;
  nextClaimId = 1;
  listeners.clear();
}

/** @internal tests only */
export function __publishedVideoObscuringClaimCountForTests(): number {
  return claims.size;
}
