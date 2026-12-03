/**
 * M6.6B — Decide whether a completed Load Older page may mutate the UI/cache.
 * Prevents in-flight older pages from contaminating an anchored pin window.
 */

export type LoadOlderCompletionDecision =
  | { action: "apply" }
  | {
      action: "discard";
      reason:
        | "conversation_changed"
        | "stale_request"
        | "pin_window_active";
    };

/**
 * Call after `await listMessages(...)` and before any merge / cache / cursor write.
 */
export function decideLoadOlderCompletion(input: {
  requestConversationId: string;
  activeConversationId: string;
  requestGeneration: number;
  activeGeneration: number;
  pinWindowActive: boolean;
}): LoadOlderCompletionDecision {
  const requested = (input.requestConversationId ?? "").trim();
  const active = (input.activeConversationId ?? "").trim();
  if (!requested || !active || requested !== active) {
    return { action: "discard", reason: "conversation_changed" };
  }
  if (input.requestGeneration !== input.activeGeneration) {
    return { action: "discard", reason: "stale_request" };
  }
  if (input.pinWindowActive) {
    return { action: "discard", reason: "pin_window_active" };
  }
  return { action: "apply" };
}
