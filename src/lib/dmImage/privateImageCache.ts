/**
 * Viewer-scoped in-memory cache for private DM photos.
 * Memory only — never localStorage, never public URLs, never expired signed URLs.
 */

export type DmPrivateImageFailureKind =
  | "signing_failure"
  | "not_readable"
  | "download_failure";

export type DmPrivateSignedView = {
  url: string | null;
  objectUrl: string | null;
  expired: boolean;
  refreshAfter: number;
  failureKind: DmPrivateImageFailureKind | null;
};

export type DmSenderPreview = {
  objectUrl: string;
  /** Prepared upload bytes; kept until signed display succeeds or cache clear. */
  blob: Blob;
};

const MAX_SIGNED_ENTRIES = 40;
const MAX_SENDER_PREVIEWS = 12;

const signedStore = new Map<string, DmPrivateSignedView>();
const senderPreviewStore = new Map<string, DmSenderPreview>();
const blobObjectUrls = new Set<string>();

function cacheKey(viewerUserId: string, messageId: string): string | null {
  const viewer = (viewerUserId ?? "").trim();
  const id = (messageId ?? "").trim();
  if (!viewer || !id) return null;
  return `${viewer}:${id}`;
}

function touchSigned(key: string, entry: DmPrivateSignedView): void {
  signedStore.delete(key);
  signedStore.set(key, entry);
  while (signedStore.size > MAX_SIGNED_ENTRIES) {
    const oldest = signedStore.keys().next().value as string | undefined;
    if (!oldest) break;
    const removed = signedStore.get(oldest);
    signedStore.delete(oldest);
    revokeOwnedObjectUrl(removed?.objectUrl ?? null);
  }
}

function revokeOwnedObjectUrl(url: string | null | undefined): void {
  if (!url || !blobObjectUrls.has(url)) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    /* ignore */
  }
  blobObjectUrls.delete(url);
}

function revokeSenderPreviewEntry(entry: DmSenderPreview | undefined): void {
  if (!entry) return;
  revokeOwnedObjectUrl(entry.objectUrl);
}

/** Create or reuse an object URL for authorized image bytes. */
export function rememberDmPrivateImageBytes(
  viewerUserId: string,
  messageId: string,
  blob: Blob,
  refreshAfter: number
): string | null {
  const key = cacheKey(viewerUserId, messageId);
  if (!key) return null;
  const existing = signedStore.get(key);
  if (existing?.objectUrl && blobObjectUrls.has(existing.objectUrl)) {
    touchSigned(key, {
      url: null,
      objectUrl: existing.objectUrl,
      expired: false,
      refreshAfter,
      failureKind: null,
    });
    return existing.objectUrl;
  }
  const objectUrl = URL.createObjectURL(blob);
  blobObjectUrls.add(objectUrl);
  if (existing?.objectUrl) revokeOwnedObjectUrl(existing.objectUrl);
  touchSigned(key, {
    url: null,
    objectUrl,
    expired: false,
    refreshAfter,
    failureKind: null,
  });
  return objectUrl;
}

export function rememberDmSenderImagePreview(
  viewerUserId: string,
  messageId: string,
  blob: Blob,
  existingObjectUrl?: string | null
): string | null {
  const key = cacheKey(viewerUserId, messageId);
  if (!key) return null;
  const prior = senderPreviewStore.get(key);
  if (prior) {
    if (existingObjectUrl && prior.objectUrl === existingObjectUrl) {
      senderPreviewStore.delete(key);
      senderPreviewStore.set(key, prior);
      return prior.objectUrl;
    }
    revokeSenderPreviewEntry(prior);
  }
  let objectUrl = existingObjectUrl?.trim() || "";
  if (objectUrl) {
    // Claim the composer-created object URL so logout/clear can revoke it.
    blobObjectUrls.add(objectUrl);
  } else {
    objectUrl = URL.createObjectURL(blob);
    blobObjectUrls.add(objectUrl);
  }
  senderPreviewStore.set(key, { objectUrl, blob });
  while (senderPreviewStore.size > MAX_SENDER_PREVIEWS) {
    const oldest = senderPreviewStore.keys().next().value as string | undefined;
    if (!oldest) break;
    revokeSenderPreviewEntry(senderPreviewStore.get(oldest));
    senderPreviewStore.delete(oldest);
  }
  return objectUrl;
}

export function getDmSenderImagePreview(
  viewerUserId: string,
  messageId: string
): string | null {
  const key = cacheKey(viewerUserId, messageId);
  if (!key) return null;
  return senderPreviewStore.get(key)?.objectUrl ?? null;
}

export function releaseDmSenderImagePreview(
  viewerUserId: string,
  messageId: string
): void {
  const key = cacheKey(viewerUserId, messageId);
  if (!key) return;
  revokeSenderPreviewEntry(senderPreviewStore.get(key));
  senderPreviewStore.delete(key);
}

export function getDmPrivateSignedView(
  viewerUserId: string,
  messageId: string,
  nowMs: number
): DmPrivateSignedView | null {
  const key = cacheKey(viewerUserId, messageId);
  if (!key) return null;
  const hit = signedStore.get(key);
  if (!hit) return null;
  if (hit.expired) return hit;
  if (hit.failureKind) {
    // Transient failures are not permanently fresh — caller may retry after refreshAfter.
    if (nowMs >= hit.refreshAfter) return null;
    return hit;
  }
  if (nowMs >= hit.refreshAfter) return null;
  return hit;
}

export function setDmPrivateSignedView(
  viewerUserId: string,
  messageId: string,
  view: DmPrivateSignedView
): void {
  const key = cacheKey(viewerUserId, messageId);
  if (!key) return;
  const prior = signedStore.get(key);
  if (prior?.objectUrl && prior.objectUrl !== view.objectUrl) {
    revokeOwnedObjectUrl(prior.objectUrl);
  }
  touchSigned(key, view);
}

export function invalidateDmPrivateSignedView(
  viewerUserId: string,
  messageId: string
): void {
  const key = cacheKey(viewerUserId, messageId);
  if (!key) return;
  const prior = signedStore.get(key);
  signedStore.delete(key);
  // Keep authorized objectUrl only if still attached; drop signed URL entry entirely.
  if (prior?.objectUrl) revokeOwnedObjectUrl(prior.objectUrl);
}

export function displayUrlForPrivateView(
  view: DmPrivateSignedView | null
): string | null {
  if (!view || view.expired || view.failureKind) return null;
  return view.objectUrl || view.url || null;
}

export function clearDmPrivateImageCache(): void {
  for (const entry of signedStore.values()) {
    revokeOwnedObjectUrl(entry.objectUrl);
  }
  signedStore.clear();
  for (const entry of senderPreviewStore.values()) {
    revokeSenderPreviewEntry(entry);
  }
  senderPreviewStore.clear();
}

export function clearDmPrivateImageCacheForViewer(viewerUserId: string): void {
  const prefix = `${(viewerUserId ?? "").trim()}:`;
  if (prefix === ":") {
    clearDmPrivateImageCache();
    return;
  }
  for (const key of [...signedStore.keys()]) {
    if (!key.startsWith(prefix)) continue;
    const entry = signedStore.get(key);
    signedStore.delete(key);
    revokeOwnedObjectUrl(entry?.objectUrl ?? null);
  }
  for (const key of [...senderPreviewStore.keys()]) {
    if (!key.startsWith(prefix)) continue;
    revokeSenderPreviewEntry(senderPreviewStore.get(key));
    senderPreviewStore.delete(key);
  }
}
