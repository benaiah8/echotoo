/**
 * Source-specific Groups overlay open/close (Feed / Post Detail).
 */

import type { GroupUpSourceScheduleContext } from "./groupUpActiveOverlayStore";

export type SourceGroupsOverlayView = "entry" | "list";

export type SourceGroupsOverlayOpenOptions = {
  /** Default `entry`. Use `list` when returning from Create/Manage "See groups". */
  view?: SourceGroupsOverlayView;
  /** Authoritative post type when known (hangout = event, experience = post). */
  sourcePostType?: "hangout" | "experience" | null;
};

type SourceGroupsOverlayState = {
  sourcePostId: string | null;
  sourceCaption: string | null;
  sourceSchedule: GroupUpSourceScheduleContext | null;
  view: SourceGroupsOverlayView;
  sourcePostType: "hangout" | "experience" | null;
};

const EMPTY: SourceGroupsOverlayState = {
  sourcePostId: null,
  sourceCaption: null,
  sourceSchedule: null,
  view: "entry",
  sourcePostType: null,
};

let state: SourceGroupsOverlayState = { ...EMPTY };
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

export function getSourceGroupsOverlayState(): SourceGroupsOverlayState {
  return state;
}

export function subscribeSourceGroupsOverlay(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isSourceGroupsOverlayOpen(
  s: SourceGroupsOverlayState = state
): boolean {
  return typeof s.sourcePostId === "string" && s.sourcePostId.length > 0;
}

export function openSourceGroupsOverlay(
  sourcePostId: string,
  sourceCaption?: string | null,
  sourceSchedule?: GroupUpSourceScheduleContext | null,
  options?: SourceGroupsOverlayOpenOptions | null
): void {
  if (!sourcePostId) return;
  const fromSchedule =
    sourceSchedule?.postType === "hangout" ||
    sourceSchedule?.postType === "experience"
      ? sourceSchedule.postType
      : null;
  const fromOptions =
    options?.sourcePostType === "hangout" ||
    options?.sourcePostType === "experience"
      ? options.sourcePostType
      : null;
  state = {
    sourcePostId,
    sourceCaption: sourceCaption ?? null,
    sourceSchedule: sourceSchedule ?? null,
    view: options?.view === "list" ? "list" : "entry",
    sourcePostType: fromOptions ?? fromSchedule,
  };
  emit();
}

/** Switch entry ↔ list without closing (same source). */
export function setSourceGroupsOverlayView(view: SourceGroupsOverlayView): void {
  if (!isSourceGroupsOverlayOpen()) return;
  if (state.view === view) return;
  state = { ...state, view };
  emit();
}

export function closeSourceGroupsOverlay(): void {
  state = { ...EMPTY };
  emit();
}
