/**
 * M5.6B — Authorize a display URL for the private fullscreen viewer.
 * Reuses fresh cache; refreshes near-expiry / missing signed URLs via sign RPC.
 * Never passes blob URLs to the sign API. Never uses public CDN helpers.
 */

import type { MessageRow } from "../../api/services/messaging";
import {
  isDmImageExpired,
  signedUrlNeedsRefresh,
} from "./clientPolicy";
import {
  displayUrlForPrivateView,
  getDmPrivateSignedView,
  getDmSenderImagePreview,
} from "./privateImageCache";
import {
  loadSignedPrivateImage,
  resignSignedPrivateImage,
} from "./privateImageSign";

export type PrivateImageViewerMessage = Pick<
  MessageRow,
  "id" | "message_kind" | "image_expires_at" | "image_expired_at"
>;

export type ResolvePrivateImageViewerUrlResult =
  | { status: "ready"; src: string; source: "cache" | "signed" | "blob" }
  | { status: "expired" }
  | {
      status: "unavailable";
      reason: "signing_failure" | "not_readable" | "missing_viewer" | "invalid";
    };

function isBlobOrDataUrl(src: string): boolean {
  const v = src.trim();
  return v.startsWith("blob:") || v.startsWith("data:image/");
}

function isHttpsUrl(src: string): boolean {
  return /^https?:\/\//i.test(src.trim());
}

export function isPrivateViewerDisplayUrl(src: string): boolean {
  const v = src.trim();
  if (!v) return false;
  return isBlobOrDataUrl(v) || isHttpsUrl(v);
}

/**
 * Prefer a still-fresh authorized cache entry; otherwise sign (unless a sender
 * blob hint is available and forceRefresh is false).
 */
export async function resolvePrivateImageViewerUrl(input: {
  viewerUserId: string | null | undefined;
  message: PrivateImageViewerMessage;
  /** Current bubble display URL — may be stale signed https or sender blob. */
  hintSrc?: string | null;
  forceRefresh?: boolean;
  nowMs?: number;
}): Promise<ResolvePrivateImageViewerUrlResult> {
  const now = input.nowMs ?? Date.now();
  const viewer = (input.viewerUserId ?? "").trim();
  const messageId = (input.message.id ?? "").trim();
  const hint = (input.hintSrc ?? "").trim() || null;

  if (!messageId) {
    return { status: "unavailable", reason: "invalid" };
  }
  if (isDmImageExpired(input.message, now)) {
    return { status: "expired" };
  }
  if (!viewer) {
    return { status: "unavailable", reason: "missing_viewer" };
  }

  if (!input.forceRefresh) {
    const cached = getDmPrivateSignedView(viewer, messageId, now);
    if (cached?.expired) {
      return { status: "expired" };
    }
    if (cached && !cached.failureKind) {
      const needsRefresh = signedUrlNeedsRefresh(cached.refreshAfter, now);
      if (!needsRefresh) {
        const display = displayUrlForPrivateView(cached);
        if (display && isPrivateViewerDisplayUrl(display)) {
          return { status: "ready", src: display, source: "cache" };
        }
      }
      // Stale/near-expiry cache: fall through to sign.
    }

    // Sender blob: authorized local bytes — never send to sign API.
    if (hint && isBlobOrDataUrl(hint)) {
      const senderPreview = getDmSenderImagePreview(viewer, messageId);
      if (senderPreview && senderPreview === hint) {
        return { status: "ready", src: hint, source: "blob" };
      }
    }
  }

  const view = input.forceRefresh
    ? await resignSignedPrivateImage(viewer, messageId)
    : await loadSignedPrivateImage(viewer, messageId);

  if (view.expired) {
    return { status: "expired" };
  }
  if (view.failureKind === "not_readable") {
    return { status: "unavailable", reason: "not_readable" };
  }
  if (view.failureKind) {
    return { status: "unavailable", reason: "signing_failure" };
  }
  const display = displayUrlForPrivateView(view);
  if (display && isPrivateViewerDisplayUrl(display)) {
    return { status: "ready", src: display, source: "signed" };
  }
  return { status: "unavailable", reason: "signing_failure" };
}
