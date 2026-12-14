/**
 * One in-flight adjacent-tab gesture. Finger progress is painted on the panes.
 * React Router is notified once, after the gesture completes.
 * A bottom-tab tap does not start a gesture.
 */

import { type MajorTabId } from "./tabSlide";

export type TabGesturePhase = "drag" | "settle" | "commit";

export type TabGesture = {
  id: number;
  from: MajorTabId;
  to: MajorTabId;
  path: string;
  /** 1: next tab (finger left). -1: previous tab (finger right). */
  sign: 1 | -1;
  phase: TabGesturePhase;
};

type Painter = (progress: number, animate: boolean) => void;

const listeners = new Set<() => void>();

let gesture: TabGesture | null = null;
let seq = 0;
let progress = 0;
let committer: ((path: string) => void) | null = null;
let painter: Painter | null = null;
const chromePainters = new Set<Painter>();

function paintAll(next: number, animate: boolean): void {
  painter?.(next, animate);
  for (const chrome of chromePainters) chrome(next, animate);
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeTabSlide(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getTabSlide(): TabGesture | null {
  return gesture;
}

export function getTabGestureProgress(): number {
  return progress;
}

export function registerTabSlideCommitter(fn: ((path: string) => void) | null): void {
  committer = fn;
}

export function registerTabGesturePainter(fn: Painter | null): void {
  painter = fn;
}

/** Page and BottomTab paint from this same call. It does not render React. */
export function registerTabChromePainter(fn: Painter): () => void {
  chromePainters.add(fn);
  return () => chromePainters.delete(fn);
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function beginTabGesture(input: {
  from: MajorTabId;
  to: MajorTabId;
  path: string;
  sign: 1 | -1;
}): TabGesture {
  seq += 1;
  progress = 0;
  gesture = { id: seq, ...input, phase: "drag" };
  emit();
  return gesture;
}

/** Remember the release target and let the container animate it. */
export function armTabGestureSettle(id: number, target: number): void {
  if (!gesture || gesture.id !== id || gesture.phase !== "drag") return;
  progress = Math.min(1, Math.max(0, target));
  gesture = { ...gesture, phase: "settle" };
  emit();
}

/** Direct paint. Does not render React. */
export function paintTabGesture(next: number, animate: boolean): void {
  if (!gesture || gesture.phase === "commit") return;
  progress = Math.min(1, Math.max(0, next));
  paintAll(progress, animate);
}

/** Fired when the Create entry dialog closes without opening Create. */
export const CREATE_SWIPE_ENTRY_DISMISSED_EVENT = "create-swipe-entry-dismissed";

export function commitTabGesture(id: number): void {
  const current = gesture;
  if (!current || current.id !== id || current.phase === "commit") return;
  gesture = { ...current, phase: "commit" };
  progress = 1;
  emit();
  paintAll(1, false);
  committer?.(current.path);
}

export function clearTabGesture(id: number): void {
  if (!gesture || gesture.id !== id) return;
  gesture = null;
  progress = 0;
  emit();
}

/**
 * The route did not change. Slide back to the source. Commit phase is allowed
 * here only so a declined Create entry or leave can return without a history write.
 */
export function retreatTabGesture(id: number): void {
  if (!gesture || gesture.id !== id || gesture.phase !== "commit") return;
  gesture = { ...gesture, phase: "settle" };
  progress = 0;
  emit();
  paintAll(0, !prefersReducedMotion());
}

export function cancelTabGesture(id: number): void {
  if (!gesture || gesture.id !== id || gesture.phase === "commit") return;
  gesture = null;
  progress = 0;
  emit();
}

export function clearTabSlideForAccountChange(): void {
  seq += 1;
  gesture = null;
  progress = 0;
  emit();
}

export function __resetTabSlideSessionForTests(): void {
  gesture = null;
  seq = 0;
  progress = 0;
  committer = null;
  painter = null;
  chromePainters.clear();
  listeners.clear();
}
