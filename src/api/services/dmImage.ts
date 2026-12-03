/**
 * Phase 1B client for the Phase 1A DM image functions.
 * Object paths are used only to complete the signed upload and are not stored on messages.
 */

import type { SendMessageResult } from "./messaging";
import { parseMessageRow } from "./messaging";
import { supabase } from "../../lib/supabaseClient";
import {
  dmImageSendErrorMessage,
  uploadFailureAllowsCommit,
} from "../../lib/dmImage/clientPolicy";

const BUCKET = "dm-images";

type UploadAuthorization = {
  alreadyCommitted: boolean;
  message: SendMessageResult["message"] | null;
  path: string | null;
  token: string | null;
};

type InvokeResult<T> = {
  data: T | null;
  error: string | null;
};

async function readInvokeError(error: unknown, data: unknown): Promise<string> {
  if (data && typeof data === "object" && "error" in data) {
    const message = (data as { error?: unknown }).error;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  const context =
    error && typeof error === "object" && "context" in error
      ? (error as { context?: { json?: () => Promise<unknown> } }).context
      : null;
  if (context && typeof context.json === "function") {
    try {
      const body = await context.json();
      if (body && typeof body === "object" && "error" in body) {
        const message = (body as { error?: unknown }).error;
        if (typeof message === "string" && message.trim()) return message.trim();
      }
    } catch {
      /* The response body is optional. */
    }
  }
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return "Could not send photo.";
}

async function invokeDmImage<T>(
  name: string,
  body: Record<string, unknown>
): Promise<InvokeResult<T>> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    return { data: null, error: await readInvokeError(error, data) };
  }
  return { data: (data ?? null) as T | null, error: null };
}

function parseCommittedMessage(raw: unknown): SendMessageResult | null {
  const record =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const message = parseMessageRow(record?.message);
  if (!message) return null;
  return {
    message,
    created: record?.created === true,
  };
}

export async function requestDmImageUpload(input: {
  conversationId: string;
  clientMessageId: string;
}): Promise<{ data: UploadAuthorization | null; error: string | null }> {
  const invoked = await invokeDmImage<Record<string, unknown>>(
    "dm-image-upload-url",
    {
      conversationId: input.conversationId,
      clientMessageId: input.clientMessageId,
    }
  );
  if (invoked.error || !invoked.data) {
    return { data: null, error: invoked.error ?? "Could not send photo." };
  }
  const data = invoked.data;
  if (data.alreadyCommitted === true) {
    const parsed = parseCommittedMessage(data);
    return {
      data: {
        alreadyCommitted: true,
        message: parsed?.message ?? null,
        path: null,
        token: null,
      },
      error: parsed ? null : "Could not send photo.",
    };
  }
  const path = typeof data.path === "string" ? data.path.trim() : "";
  const token = typeof data.token === "string" ? data.token.trim() : "";
  if (!path.startsWith("r/") || path.includes("..") || !token) {
    return { data: null, error: "Could not send photo." };
  }
  return {
    data: {
      alreadyCommitted: false,
      message: null,
      path,
      token,
    },
    error: null,
  };
}

export async function uploadDmImageBytes(input: {
  path: string;
  token: string;
  blob: Blob;
  contentType: "image/jpeg" | "image/webp";
}): Promise<{ ok: true } | { ok: false; error: string; alreadyUploaded: boolean }> {
  const file = new File([input.blob], "photo", { type: input.contentType });
  const uploaded = await supabase.storage
    .from(BUCKET)
    .uploadToSignedUrl(input.path, input.token, file, {
      contentType: input.contentType,
      upsert: false,
    });
  if (!uploaded.error) return { ok: true };
  const message = uploaded.error.message || "Could not upload photo.";
  return {
    ok: false,
    error: message,
    alreadyUploaded: uploadFailureAllowsCommit(message),
  };
}

export async function commitDmImageMessage(input: {
  conversationId: string;
  clientMessageId: string;
}): Promise<{ data: SendMessageResult | null; error: string | null }> {
  const invoked = await invokeDmImage<Record<string, unknown>>("dm-image-commit", {
    conversationId: input.conversationId,
    clientMessageId: input.clientMessageId,
  });
  if (invoked.error || !invoked.data) {
    return { data: null, error: invoked.error ?? "Could not send photo." };
  }
  const parsed = parseCommittedMessage({
    message: invoked.data.message,
    created: invoked.data.created === true,
  });
  if (!parsed) return { data: null, error: "Could not send photo." };
  return { data: parsed, error: null };
}

export type SignedDmImage = {
  messageId: string;
  expired: boolean;
  signedUrl: string | null;
  expiresIn: number | null;
};

export async function signDmImageMessages(
  messageIds: string[]
): Promise<{ data: SignedDmImage[] | null; error: string | null }> {
  const invoked = await invokeDmImage<{ images?: unknown }>("dm-image-sign", {
    messageIds,
  });
  if (invoked.error || !invoked.data) {
    return { data: null, error: invoked.error ?? "Could not load photo." };
  }
  const images = Array.isArray(invoked.data.images) ? invoked.data.images : [];
  const parsed: SignedDmImage[] = [];
  for (const raw of images) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const messageId = typeof row.messageId === "string" ? row.messageId : "";
    if (!messageId) continue;
    const signedUrl = typeof row.signedUrl === "string" ? row.signedUrl : null;
    const expiresIn =
      typeof row.expiresIn === "number" && Number.isFinite(row.expiresIn)
        ? row.expiresIn
        : null;
    parsed.push({
      messageId,
      expired: row.expired === true,
      signedUrl: row.expired === true ? null : signedUrl,
      expiresIn,
    });
  }
  return { data: parsed, error: null };
}

function imageSendError(raw: string): Error & { dmCode: string } {
  const error = new Error(dmImageSendErrorMessage(raw)) as Error & {
    dmCode: string;
  };
  error.dmCode = raw;
  return error;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Reserve, upload, and commit one photo. A repeated clientMessageId is idempotent.
 * The message is returned only after commit succeeds.
 */
export async function sendDirectImageMessage(input: {
  conversationId: string;
  clientMessageId: string;
  blob: Blob;
  contentType: "image/jpeg" | "image/webp";
}): Promise<{ data: SendMessageResult | null; error: unknown }> {
  const reserved = await requestDmImageUpload({
    conversationId: input.conversationId,
    clientMessageId: input.clientMessageId,
  });
  if (reserved.error || !reserved.data) {
    return { data: null, error: imageSendError(reserved.error ?? "") };
  }
  if (reserved.data.alreadyCommitted && reserved.data.message) {
    return {
      data: { message: reserved.data.message, created: false },
      error: null,
    };
  }
  if (!reserved.data.path || !reserved.data.token) {
    return { data: null, error: new Error("Could not send photo.") };
  }

  const uploaded = await uploadDmImageBytes({
    path: reserved.data.path,
    token: reserved.data.token,
    blob: input.blob,
    contentType: input.contentType,
  });
  if (!uploaded.ok && !uploaded.alreadyUploaded) {
    return { data: null, error: new Error("Could not upload photo.") };
  }

  let lastError = "Could not send photo.";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const committed = await commitDmImageMessage({
      conversationId: input.conversationId,
      clientMessageId: input.clientMessageId,
    });
    if (committed.data) return { data: committed.data, error: null };
    lastError = committed.error ?? lastError;
    if (!lastError.includes("DM_IMAGE_OBJECT_NOT_READY") || attempt === 2) break;
    await sleep(300);
  }
  return { data: null, error: imageSendError(lastError) };
}
