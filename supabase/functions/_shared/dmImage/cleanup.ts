import { DM_IMAGE_EXPIRED_PREVIEW, DM_IMAGE_PREVIEW } from "./policy.ts";

/** storage-js signed upload URLs stay valid for two hours. */
export const DM_IMAGE_UPLOAD_TOKEN_MS = 2 * 60 * 60 * 1000;

export function storageRemoveSucceeded(errorMessage: string | null): boolean {
  if (!errorMessage) return true;
  const lower = errorMessage.toLowerCase();
  return (
    lower.includes("not found") ||
    lower.includes("not_found") ||
    lower.includes("404")
  );
}

export function shouldMarkPhotoExpired(input: {
  lastMessageAt: string | null;
  messageCreatedAt: string;
  lastMessageSenderId: string | null;
  messageSenderId: string;
  lastMessagePreview: string | null;
}): boolean {
  return (
    input.lastMessagePreview === DM_IMAGE_PREVIEW &&
    input.lastMessageSenderId === input.messageSenderId &&
    input.lastMessageAt === input.messageCreatedAt
  );
}

export function expiredInboxPreview(): string {
  return DM_IMAGE_EXPIRED_PREVIEW;
}

/**
 * Drop the reservation row only after Storage deletion is confirmed
 * (including a missing object) and the upload token can no longer recreate it.
 * A failed removal stays tracked and claimable, including after three hours.
 */
export function shouldDropAbandonedReservation(input: {
  removalConfirmed: boolean;
  createdAtMs: number;
  nowMs: number;
}): boolean {
  if (!input.removalConfirmed) return false;
  return input.nowMs - input.createdAtMs >= DM_IMAGE_UPLOAD_TOKEN_MS;
}
