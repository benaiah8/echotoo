/**
 * One in-flight major-tab slide. The latest tap replaces it.
 * React Router is notified once, when the slide commits.
 *
 * Finger-driven navigation is not enabled. It should reuse this session:
 * progress 0–1, direction, the same from/to surfaces, cancel versus complete,
 * and one history commit. Write transforms on the pane nodes during the
 * pointer move. Do not render React on each move. A gesture must not claim
 * vertical scrolling, Duo, People or media carousels, text fields, the
 * keyboard, drawers, native edge-back, or browser back.
 */

import {
  clearTabSlideIfCurrent,
  isMajorTab,
  markTabSlideCommitting,
  reduceTabSlideRequest,
  type LiveTabSlide,
  type MajorTabId,
  type TabSlideRequestEffect,
  type TabSlideSession,
} from "./tabSlide";

const listeners = new Set<() => void>();

let session: TabSlideSession = { slide: null, seq: 0, scrollY: {} };
let restoreY = 0;
let committer: ((path: string) => void) | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeTabSlide(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getTabSlide(): LiveTabSlide | null {
  return session.slide;
}

export function getTabSlideSnapshot(): TabSlideSession {
  return session;
}

export function registerTabSlideCommitter(fn: ((path: string) => void) | null): void {
  committer = fn;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function requestMajorTabSlide(input: {
  from: MajorTabId | null;
  to: MajorTabId;
  path: string;
}): TabSlideRequestEffect {
  const reduced = reduceTabSlideRequest(session, {
    ...input,
    reduceMotion: prefersReducedMotion(),
  });
  session = reduced.session;
  if (reduced.effect.type === "cancel") restoreY = session.scrollY[input.to] ?? restoreY;
  emit();
  return reduced.effect;
}

export function rememberTabScroll(tab: MajorTabId, y: number): void {
  session = { ...session, scrollY: { ...session.scrollY, [tab]: y } };
}

export function rememberedTabScroll(tab: MajorTabId): number {
  return session.scrollY[tab] ?? 0;
}

export function noteSlideRestoreY(y: number): void {
  restoreY = y;
}

export function consumeSlideRestoreY(): number {
  return restoreY;
}

/** Ask the router to commit. A stale id does nothing. */
export function commitTabSlide(id: number): void {
  const current = session.slide;
  if (!current || current.id !== id || current.committing) return;
  session = markTabSlideCommitting(session, id);
  restoreY = session.scrollY[current.to] ?? 0;
  emit();
  committer?.(current.path);
}

export function settleTabSlide(id: number): void {
  const next = clearTabSlideIfCurrent(session, id);
  if (next === session) return;
  session = next;
  emit();
}

export function cancelTabSlideSession(): void {
  if (!session.slide) return;
  const from = session.slide.from;
  restoreY = session.scrollY[from] ?? restoreY;
  session = { ...session, slide: null };
  emit();
}

export function clearTabSlideForAccountChange(): void {
  session = { slide: null, seq: session.seq, scrollY: {} };
  restoreY = 0;
  emit();
}

export function majorTabIdOf(tab: string | null | undefined): MajorTabId | null {
  return isMajorTab(tab) ? tab : null;
}

export function __resetTabSlideSessionForTests(): void {
  session = { slide: null, seq: 0, scrollY: {} };
  restoreY = 0;
  committer = null;
  listeners.clear();
}
