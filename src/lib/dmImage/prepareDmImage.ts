import { isNativeApp } from "../storage/utils/capacitorDetection";
import {
  normalizeImageForUploadWithPolicy,
  type ImageNormalizePolicy,
} from "../postImagePipeline";
import {
  dmImageAttachmentRejection,
  dmImageByteLengthAllowed,
} from "./clientPolicy";

const DM_IMAGE_POLICY: ImageNormalizePolicy = {
  maxEdgePx: 1600,
  webpQuality: 0.74,
  jpegQuality: 0.78,
};

const DM_IMAGE_SMALLER_POLICY: ImageNormalizePolicy = {
  maxEdgePx: 1280,
  webpQuality: 0.62,
  jpegQuality: 0.66,
};

export type PreparedDmImage = {
  blob: Blob;
  contentType: "image/jpeg" | "image/webp";
};

function asDmContentType(
  contentType: string
): PreparedDmImage["contentType"] | null {
  if (contentType === "image/jpeg" || contentType === "image/webp") {
    return contentType;
  }
  return null;
}

/** Yield so React can paint "preparing" before canvas encode blocks the WebView. */
export function yieldForDmImageUi(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        window.setTimeout(resolve, 0);
      });
      return;
    }
    window.setTimeout(resolve, 0);
  });
}

async function normalize(
  file: File,
  policy: ImageNormalizePolicy
): Promise<PreparedDmImage> {
  const normalized = await normalizeImageForUploadWithPolicy(file, policy);
  const contentType = asDmContentType(normalized.contentType);
  if (!contentType) {
    throw new Error("This photo format isn't supported. Use a JPEG or WebP photo.");
  }
  if (!dmImageByteLengthAllowed(normalized.blob.size)) {
    throw new Error("DM_IMAGE_TOO_LARGE");
  }
  return { blob: normalized.blob, contentType };
}

function isTooLargeError(error: unknown): boolean {
  return error instanceof Error && error.message === "DM_IMAGE_TOO_LARGE";
}

/**
 * Compress one still photo to JPEG or WebP under the backend byte limit.
 * Callers must already have rejected GIFs, video, and documents.
 *
 * On native, start with the smaller policy so large camera HEIC/JPEG usually
 * finish in one encode pass (avoids a second full decode on Android WebView).
 * True off-main-thread canvas work still requires shared pipeline changes.
 */
export async function prepareDmImageFile(file: File): Promise<PreparedDmImage> {
  const rejected = dmImageAttachmentRejection(file);
  if (rejected) throw new Error(rejected);

  await yieldForDmImageUi();

  if (isNativeApp()) {
    // One encode pass for typical camera photos; larger policy cannot shrink a
    // result that already exceeded the byte limit at 1280.
    return normalize(file, DM_IMAGE_SMALLER_POLICY);
  }

  try {
    return await normalize(file, DM_IMAGE_POLICY);
  } catch (error) {
    if (!isTooLargeError(error)) {
      throw error;
    }
  }
  await yieldForDmImageUi();
  return normalize(file, DM_IMAGE_SMALLER_POLICY);
}
