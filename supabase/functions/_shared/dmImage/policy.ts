/**
 * Mirrors the reservation rules in
 * supabase/migrations/20261127120000_dm_image_messages.sql.
 * SQL remains the authority at reserve and commit time.
 */

export const DM_IMAGE_MAX_BYTES = 1_572_864;
export const DM_IMAGE_REQUEST_CAP = 2;
export const DM_IMAGE_PENDING_CAP = 3;
export const DM_IMAGE_RETENTION_DAYS = 14;
export const DM_IMAGE_DOWNLOAD_TTL_SEC = 120;
export const DM_IMAGE_SIGN_BATCH_LIMIT = 30;
export const DM_IMAGE_PREVIEW = "Photo";
export const DM_IMAGE_EXPIRED_PREVIEW = "Photo expired";

export type DmAccessMode = "denied" | "request" | "full";

export type ReserveDecision =
  | { ok: true }
  | {
      ok: false;
      code:
        | "DM_DIRECT_ACCESS_DENIED"
        | "DM_STRANGER_LIMIT_REACHED"
        | "DM_IMAGE_RESERVATION_LIMIT";
    };

/**
 * A retry of the caller's own live reservation does not take another slot.
 * Request mode counts committed qualifying messages plus other live reservations.
 * Every mode shares a small pending cap so unused uploads cannot fill storage.
 */
export function decideDmImageReservation(input: {
  mode: DmAccessMode;
  qualifyingMessages: number;
  otherPendingInConversation: number;
  otherPendingForSender: number;
  retryingOwnLiveReservation: boolean;
}): ReserveDecision {
  if (input.retryingOwnLiveReservation) return { ok: true };
  if (input.mode === "denied") {
    return { ok: false, code: "DM_DIRECT_ACCESS_DENIED" };
  }
  if (input.otherPendingForSender >= DM_IMAGE_PENDING_CAP) {
    return { ok: false, code: "DM_IMAGE_RESERVATION_LIMIT" };
  }
  if (
    input.mode === "request" &&
    input.qualifyingMessages + input.otherPendingInConversation >=
      DM_IMAGE_REQUEST_CAP
  ) {
    return { ok: false, code: "DM_STRANGER_LIMIT_REACHED" };
  }
  return { ok: true };
}

export function dmImageByteLengthAllowed(byteLength: number): boolean {
  return (
    Number.isInteger(byteLength) &&
    byteLength > 0 &&
    byteLength <= DM_IMAGE_MAX_BYTES
  );
}

export type CommitIdempotency = "proceed" | "return_existing" | "conflict";

export function decideDmImageCommitIdempotency(
  existingKind: string | null
): CommitIdempotency {
  if (existingKind == null) return "proceed";
  if (existingKind === "image") return "return_existing";
  return "conflict";
}
