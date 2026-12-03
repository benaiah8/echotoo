/**
 * Nested Back guard for Group Up Requesters overlay (Messages).
 * PeoplePage Android Back must not leave the tab while the overlay owns Back
 * (same-event grace after close; independent of composer guards).
 */

let openCount = 0;
let suppressUnderlyingBackUntil = 0;
const SUPPRESS_UNDERLYING_BACK_MS = 200;

export function notifyGroupUpRequestersOverlayOpened(): void {
  openCount += 1;
}

export function notifyGroupUpRequestersOverlayClosed(): void {
  openCount = Math.max(0, openCount - 1);
  suppressUnderlyingBackUntil = Date.now() + SUPPRESS_UNDERLYING_BACK_MS;
}

/**
 * Fail-safe: drop ownership when leaving People.
 * Clears the brief post-close suppress window as well.
 */
export function resetGroupUpRequestersOverlayBackGuard(): void {
  openCount = 0;
  suppressUnderlyingBackUntil = 0;
}

/**
 * Clamp openCount without clearing the post-close suppress window.
 */
export function releaseGroupUpRequestersOverlayBackOwnership(): void {
  openCount = 0;
}

/** True while the requesters overlay owns Back or just handled hardware Back. */
export function shouldSuppressUnderlyingBackForGroupUpRequestersOverlay(): boolean {
  return openCount > 0 || Date.now() < suppressUnderlyingBackUntil;
}

export function __getGroupUpRequestersOverlayOpenCountForTests(): number {
  return openCount;
}

export function __resetGroupUpRequestersOverlayBackGuardForTests(): void {
  openCount = 0;
  suppressUnderlyingBackUntil = 0;
}
