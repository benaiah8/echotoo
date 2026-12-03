/**
 * Nested Back guard for Group Up request-note composer above People.
 * PeoplePage Android Back must not leave the tab while the composer owns Back
 * (including swipe exit-hold / same-event grace after close).
 */

let openCount = 0;
let suppressUnderlyingBackUntil = 0;
const SUPPRESS_UNDERLYING_BACK_MS = 200;

export function notifyGroupUpRequestNoteComposerOpened(): void {
  openCount += 1;
}

export function notifyGroupUpRequestNoteComposerClosed(): void {
  openCount = Math.max(0, openCount - 1);
  suppressUnderlyingBackUntil = Date.now() + SUPPRESS_UNDERLYING_BACK_MS;
}

/**
 * Fail-safe: drop ownership when leaving People.
 * Clears the brief post-close suppress window as well.
 */
export function resetGroupUpRequestNoteComposerBackGuard(): void {
  openCount = 0;
  suppressUnderlyingBackUntil = 0;
}

/**
 * Clamp openCount without clearing the post-close suppress window.
 * Use when the composer is known closed but the same Back press may still
 * reach PeoplePage after the composer listener runs.
 */
export function releaseGroupUpRequestNoteComposerBackOwnership(): void {
  openCount = 0;
}

/** True while the composer owns Back or just handled hardware Back. */
export function shouldSuppressUnderlyingBackForGroupUpRequestNoteComposer(): boolean {
  return openCount > 0 || Date.now() < suppressUnderlyingBackUntil;
}

export function __getGroupUpRequestNoteComposerOpenCountForTests(): number {
  return openCount;
}

export function __resetGroupUpRequestNoteComposerBackGuardForTests(): void {
  openCount = 0;
  suppressUnderlyingBackUntil = 0;
}
