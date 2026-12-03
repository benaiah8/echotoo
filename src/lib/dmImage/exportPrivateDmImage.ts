/**
 * M5.6C — Save / download private DM+group images from the fullscreen viewer.
 * Always re-authorizes via sign before fetch. Never exports from sender blobs alone.
 * Native: Cache + Share sheet. Web: Blob download. No new Capacitor plugins.
 */

import { isNativeApp } from "../storage/utils/capacitorDetection";
import { DM_IMAGE_MAX_BYTES, isDmImageExpired } from "./clientPolicy";
import {
  resolvePrivateImageViewerUrl,
  type PrivateImageViewerMessage,
} from "./resolvePrivateImageViewerUrl";

const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/png",
]);

export type PrivateDmImageExportOutcome =
  | "native_share"
  | "download"
  | "cancelled";

export type PrivateDmImageExportResult =
  | { ok: true; outcome: PrivateDmImageExportOutcome }
  | {
      ok: false;
      code:
        | "expired"
        | "unauthorized"
        | "unavailable"
        | "network"
        | "invalid_image"
        | "share_failed"
        | "closed";
      message: string;
    };

export function privateDmImageExportFilename(contentType: string): string {
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime === "image/webp") return "echotoo-photo.webp";
  if (mime === "image/png") return "echotoo-photo.png";
  return "echotoo-photo.jpg";
}

export function privateDmImageExportExtension(contentType: string): string {
  const name = privateDmImageExportFilename(contentType);
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i) : ".jpg";
}

export function isAuthorizedExportUrl(src: string): boolean {
  const v = src.trim();
  if (!v) return false;
  if (v.startsWith("blob:") || v.startsWith("data:")) return false;
  return /^https?:\/\//i.test(v);
}

export function validatePrivateDmImageBlob(blob: Blob): {
  ok: true;
  contentType: string;
} | {
  ok: false;
  code: "invalid_image";
  message: string;
} {
  if (!(blob instanceof Blob) || blob.size <= 0) {
    return {
      ok: false,
      code: "invalid_image",
      message: "Couldn't download that photo.",
    };
  }
  if (blob.size > DM_IMAGE_MAX_BYTES) {
    return {
      ok: false,
      code: "invalid_image",
      message: "That photo is too large to save.",
    };
  }
  const contentType =
    (blob.type || "").split(";")[0]?.trim().toLowerCase() || "";
  if (!contentType || !ALLOWED_MIME.has(contentType)) {
    return {
      ok: false,
      code: "invalid_image",
      message: "This photo format can't be saved.",
    };
  }
  return { ok: true, contentType };
}

export async function fetchAuthorizedPrivateDmImage(
  signedUrl: string
): Promise<
  | { ok: true; blob: Blob; contentType: string }
  | { ok: false; code: "network" | "invalid_image"; message: string }
> {
  if (!isAuthorizedExportUrl(signedUrl)) {
    return {
      ok: false,
      code: "invalid_image",
      message: "Couldn't authorize that photo.",
    };
  }
  let response: Response;
  try {
    response = await fetch(signedUrl, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
    });
  } catch {
    return {
      ok: false,
      code: "network",
      message: "Couldn't download that photo. Check your connection.",
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      code: "network",
      message: "Couldn't download that photo.",
    };
  }
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch {
    return {
      ok: false,
      code: "network",
      message: "Couldn't download that photo.",
    };
  }
  const headerType =
    response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ??
    "";
  const typed =
    blob.type && ALLOWED_MIME.has(blob.type.split(";")[0]?.trim().toLowerCase())
      ? blob
      : headerType && ALLOWED_MIME.has(headerType)
        ? new Blob([blob], { type: headerType })
        : blob;
  const validated = validatePrivateDmImageBlob(typed);
  if (!validated.ok) return validated;
  return { ok: true, blob: typed, contentType: validated.contentType };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onloadend = () => {
      const s = fr.result as string;
      const comma = s.indexOf(",");
      resolve(comma >= 0 ? s.slice(comma + 1) : s);
    };
    fr.onerror = () => reject(fr.error ?? new Error("read failed"));
    fr.readAsDataURL(blob);
  });
}

/** Web: temporary object URL + `<a download>`; always revokes. */
export function downloadPrivateDmImageBlob(
  blob: Blob,
  contentType: string
): void {
  const filename = privateDmImageExportFilename(contentType);
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function isShareCancellation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String((error as { name?: unknown }).name) : "";
  if (name === "AbortError") return true;
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  const lower = message.toLowerCase();
  return (
    lower.includes("cancel") ||
    lower.includes("dismiss") ||
    lower.includes("share canceled") ||
    lower.includes("share cancelled")
  );
}

/**
 * Native: write to Directory.Cache and open the system Share sheet.
 * Does not claim Photos save succeeded — only that Share was presented.
 */
export async function sharePrivateDmImageNative(
  blob: Blob,
  contentType: string
): Promise<
  | { ok: true; outcome: "native_share" | "cancelled" }
  | { ok: false; code: "share_failed"; message: string }
> {
  const ext = privateDmImageExportExtension(contentType);
  const path = `echotoo-dm-photo-${Date.now()}${ext}`;
  try {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    const { Share } = await import("@capacitor/share");
    const b64 = await blobToBase64(blob);
    await Filesystem.writeFile({
      path,
      data: b64,
      directory: Directory.Cache,
    });
    const { uri } = await Filesystem.getUri({
      directory: Directory.Cache,
      path,
    });
    try {
      await Share.share({
        title: "EchoToo photo",
        url: uri,
      });
      return { ok: true, outcome: "native_share" };
    } catch (error) {
      if (isShareCancellation(error)) {
        return { ok: true, outcome: "cancelled" };
      }
      return {
        ok: false,
        code: "share_failed",
        message: "Couldn't open the share sheet.",
      };
    } finally {
      // Delayed cleanup so the OS can still read the shared file.
      window.setTimeout(() => {
        void Filesystem.deleteFile({
          path,
          directory: Directory.Cache,
        }).catch(() => undefined);
      }, 60_000);
    }
  } catch {
    return {
      ok: false,
      code: "share_failed",
      message: "Couldn't prepare that photo to save.",
    };
  }
}

/**
 * Fresh-sign → fetch → web download or native Share.
 * Sender blobs never authorize export by themselves.
 */
export async function exportPrivateDmImage(input: {
  viewerUserId: string | null | undefined;
  message: PrivateImageViewerMessage;
  /** When false after await, suppress success UX (viewer closed). */
  isCurrent?: () => boolean;
  nowMs?: number;
}): Promise<PrivateDmImageExportResult> {
  const now = input.nowMs ?? Date.now();
  if (isDmImageExpired(input.message, now)) {
    return {
      ok: false,
      code: "expired",
      message: "This photo has expired.",
    };
  }

  // Always force a fresh membership-gated signature before export.
  const authorized = await resolvePrivateImageViewerUrl({
    viewerUserId: input.viewerUserId,
    message: input.message,
    hintSrc: null,
    forceRefresh: true,
    nowMs: now,
  });

  if (input.isCurrent && !input.isCurrent()) {
    return { ok: false, code: "closed", message: "Closed." };
  }

  if (authorized.status === "expired") {
    return {
      ok: false,
      code: "expired",
      message: "This photo has expired.",
    };
  }
  if (authorized.status !== "ready") {
    return {
      ok: false,
      code: "unauthorized",
      message: "You're not allowed to save this photo.",
    };
  }
  if (
    authorized.source === "blob" ||
    !isAuthorizedExportUrl(authorized.src)
  ) {
    return {
      ok: false,
      code: "unauthorized",
      message: "You're not allowed to save this photo.",
    };
  }

  const fetched = await fetchAuthorizedPrivateDmImage(authorized.src);
  if (input.isCurrent && !input.isCurrent()) {
    return { ok: false, code: "closed", message: "Closed." };
  }
  if (!fetched.ok) {
    return fetched;
  }

  if (isNativeApp()) {
    const shared = await sharePrivateDmImageNative(
      fetched.blob,
      fetched.contentType
    );
    if (!shared.ok) return shared;
    if (shared.outcome === "cancelled") {
      return { ok: true, outcome: "cancelled" };
    }
    return { ok: true, outcome: "native_share" };
  }

  try {
    downloadPrivateDmImageBlob(fetched.blob, fetched.contentType);
    return { ok: true, outcome: "download" };
  } catch {
    return {
      ok: false,
      code: "share_failed",
      message: "Couldn't download that photo.",
    };
  }
}
