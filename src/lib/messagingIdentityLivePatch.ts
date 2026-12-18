/**
 * Arch-5A.1C Stage L — local messaging identity patch from profile:updated.
 * Same-tab only. No Realtime, polling, or remote peer freshness.
 */

import type {
  ConversationMemberRow,
  InboxConversationRow,
  InboxMemberPreview,
} from "../api/services/messaging";
import {
  isLoadableUploadedAvatar,
  resolvePrimaryProfileFaceUrl,
} from "./avatarDisplayUrl";
import {
  patchDmConversationParticipantsIdentity,
  type ParticipantMemberMeta,
} from "./dmConversationParticipantsCache";
import { patchDmInboxParticipantIdentityRows } from "./dmInboxCache";
import {
  patchGroupConversationMemberIdentity,
  type GroupMemberPreview,
} from "./groupConversationIdentityCache";
import { primeMessagingParticipantAvatarCache } from "./messagingParticipantFacePrime";
import { normalizeEchoPreset } from "./profilePhotos";
import type { ProfileAuthorDisplayPayload } from "./profileAuthorSync";

export type MessagingIdentityLivePatchResult = {
  changed: boolean;
  subjectUserId: string;
};

function subjectId(payload: ProfileAuthorDisplayPayload): string {
  return typeof payload.user_id === "string" ? payload.user_id.trim() : "";
}

/**
 * Resolve authoritative compact messaging face fields from a parsed profile event.
 * Photos omitted → avatar_url is undefined (caller preserves).
 * Photos present → avatar_url is upload URL or null (authoritative, incl. removal).
 */
export function resolveMessagingIdentityCompact(
  payload: ProfileAuthorDisplayPayload,
): {
  display_name: string | null;
  username: string | null;
  /** undefined = photos omitted — preserve prior avatar_url */
  avatar_url?: string | null;
  echo_preset_included: boolean;
  echo_preset?: string | null;
} {
  const echo_preset_included = payload.echo_preset_included === true;
  const echo_preset = echo_preset_included
    ? normalizeEchoPreset(payload.echo_preset) ?? null
    : undefined;

  const base = {
    display_name: payload.display_name ?? null,
    username: payload.username ?? null,
    echo_preset_included,
    ...(echo_preset_included ? { echo_preset: echo_preset ?? null } : {}),
  };

  if (payload.profile_photos_included !== true) {
    return base;
  }

  const photos = Array.isArray(payload.profile_photos)
    ? payload.profile_photos
    : [];
  const face =
    resolvePrimaryProfileFaceUrl({
      avatar_url: payload.avatar_url,
      profile_photos: photos,
      echo_preset: echo_preset_included
        ? (echo_preset ?? null)
        : payload.echo_preset,
    }) ?? null;
  const uploadFace =
    face && isLoadableUploadedAvatar(face) ? face : null;

  return {
    ...base,
    avatar_url: uploadFace,
  };
}

function echoUnchanged(
  existingPresent: boolean,
  existingValue: string | null | undefined,
  nextIncluded: boolean,
  nextValue: string | null | undefined,
): boolean {
  if (!nextIncluded) return true;
  if (!existingPresent) {
    return nextValue === undefined;
  }
  return existingValue === nextValue;
}

/**
 * Patch one snake_case participant / member row. Same reference when unchanged.
 * Rejects mismatched subjects.
 */
export function patchMessagingParticipantMemberRow<
  T extends {
    user_id: string;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    echo_preset?: string | null;
  },
>(existing: T, payload: ProfileAuthorDisplayPayload): T {
  const subject = subjectId(payload);
  if (!subject || existing.user_id !== subject) return existing;

  const compact = resolveMessagingIdentityCompact(payload);
  const hadEcho = Object.prototype.hasOwnProperty.call(existing, "echo_preset");
  const prevEcho = hadEcho ? (existing.echo_preset ?? null) : undefined;

  const nextAvatar =
    compact.avatar_url !== undefined
      ? compact.avatar_url
      : existing.avatar_url;

  let nextEcho: string | null | undefined = prevEcho;
  let nextEchoPresent = hadEcho;
  if (compact.echo_preset_included) {
    nextEcho = compact.echo_preset ?? null;
    nextEchoPresent = true;
  }

  const sameEcho = echoUnchanged(
    hadEcho,
    prevEcho,
    compact.echo_preset_included,
    nextEcho,
  );
  if (
    existing.display_name === compact.display_name &&
    existing.username === compact.username &&
    existing.avatar_url === nextAvatar &&
    sameEcho
  ) {
    return existing;
  }

  const next: T = {
    ...existing,
    display_name: compact.display_name,
    username: compact.username,
    avatar_url: nextAvatar,
  };
  if (nextEchoPresent) {
    next.echo_preset = nextEcho ?? null;
  } else {
    delete (next as { echo_preset?: string | null }).echo_preset;
  }
  return next;
}

/** Direct inbox row partner identity (other_user_id match). */
export function patchMessagingInboxDirectRow(
  row: InboxConversationRow,
  payload: ProfileAuthorDisplayPayload,
): InboxConversationRow {
  const subject = subjectId(payload);
  if (!subject || row.other_user_id !== subject) return row;

  const compact = resolveMessagingIdentityCompact(payload);
  const hadEcho = Object.prototype.hasOwnProperty.call(row, "echo_preset");
  const prevEcho = hadEcho ? (row.echo_preset ?? null) : undefined;

  const nextAvatar =
    compact.avatar_url !== undefined ? compact.avatar_url : row.avatar_url;

  let nextEcho: string | null | undefined = prevEcho;
  let nextEchoPresent = hadEcho;
  if (compact.echo_preset_included) {
    nextEcho = compact.echo_preset ?? null;
    nextEchoPresent = true;
  }

  const sameEcho = echoUnchanged(
    hadEcho,
    prevEcho,
    compact.echo_preset_included,
    nextEcho,
  );
  if (
    row.display_name === compact.display_name &&
    row.username === compact.username &&
    row.avatar_url === nextAvatar &&
    sameEcho
  ) {
    return row;
  }

  const next: InboxConversationRow = {
    ...row,
    display_name: compact.display_name,
    username: compact.username,
    avatar_url: nextAvatar,
  };
  if (nextEchoPresent) {
    next.echo_preset = nextEcho ?? null;
  } else {
    delete (next as { echo_preset?: string | null }).echo_preset;
  }
  return next;
}

export function patchMessagingInboxMemberPreview(
  preview: InboxMemberPreview,
  payload: ProfileAuthorDisplayPayload,
): InboxMemberPreview {
  return patchMessagingParticipantMemberRow(preview, payload);
}

export function patchMessagingGroupMemberPreview(
  preview: GroupMemberPreview,
  payload: ProfileAuthorDisplayPayload,
): GroupMemberPreview {
  const subject = subjectId(payload);
  if (!subject || preview.userId !== subject) return preview;

  const compact = resolveMessagingIdentityCompact(payload);
  const hadEcho = preview.echoPreset !== undefined;
  const prevEcho = hadEcho ? (preview.echoPreset ?? null) : undefined;

  const nextAvatar =
    compact.avatar_url !== undefined
      ? compact.avatar_url
      : (preview.avatarUrl ?? null);

  let nextEcho: string | null | undefined = prevEcho;
  let nextEchoPresent = hadEcho;
  if (compact.echo_preset_included) {
    nextEcho = compact.echo_preset ?? null;
    nextEchoPresent = true;
  }

  const sameEcho = echoUnchanged(
    hadEcho,
    prevEcho,
    compact.echo_preset_included,
    nextEcho,
  );
  if (
    (preview.displayName ?? null) === compact.display_name &&
    (preview.username ?? null) === compact.username &&
    (preview.avatarUrl ?? null) === nextAvatar &&
    sameEcho
  ) {
    return preview;
  }

  const next: GroupMemberPreview = {
    ...preview,
    displayName: compact.display_name,
    username: compact.username,
    avatarUrl: nextAvatar,
  };
  if (nextEchoPresent) {
    next.echoPreset = nextEcho ?? null;
  } else {
    delete next.echoPreset;
  }
  return next;
}

/**
 * OtherProfile-shaped mounted DM partner. Same reference when unchanged.
 */
export function patchMessagingOtherProfile<
  T extends {
    user_id: string;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    echo_preset: string | null;
  },
>(existing: T, payload: ProfileAuthorDisplayPayload): T {
  const subject = subjectId(payload);
  if (!subject || existing.user_id !== subject) return existing;

  const compact = resolveMessagingIdentityCompact(payload);
  const nextAvatar =
    compact.avatar_url !== undefined
      ? compact.avatar_url
      : existing.avatar_url;
  const nextEcho = compact.echo_preset_included
    ? (compact.echo_preset ?? null)
    : existing.echo_preset;

  if (
    existing.display_name === compact.display_name &&
    existing.username === compact.username &&
    existing.avatar_url === nextAvatar &&
    existing.echo_preset === nextEcho
  ) {
    return existing;
  }

  return {
    ...existing,
    display_name: compact.display_name,
    username: compact.username,
    avatar_url: nextAvatar,
    echo_preset: nextEcho,
  };
}

export function patchMessagingGroupMembersArray(
  members: ConversationMemberRow[],
  payload: ProfileAuthorDisplayPayload,
): ConversationMemberRow[] {
  const subject = subjectId(payload);
  if (!subject || members.length === 0) return members;

  let changed = false;
  const next = members.map((m) => {
    const patched = patchMessagingParticipantMemberRow(m, payload);
    if (patched !== m) changed = true;
    return patched;
  });
  return changed ? next : members;
}

function maybePrimeAfterPatch(
  userId: string,
  avatar_url: string | null,
  echo_preset: string | null | undefined,
  echoPresent: boolean,
): void {
  const meta: {
    user_id: string;
    avatar_url: string | null;
    echo_preset?: string | null;
  } = { user_id: userId, avatar_url };
  if (echoPresent) {
    meta.echo_preset = echo_preset ?? null;
  }
  // Empty authoritative face: Arch-4B already cleared avatar_cache. Do not prime.
  const face = resolvePrimaryProfileFaceUrl({
    avatar_url,
    echo_preset: echoPresent ? (echo_preset ?? null) : null,
    profile_photos: null,
  });
  if (!face) return;
  primeMessagingParticipantAvatarCache(meta);
}

/**
 * Apply authoritative local identity to viewer-scoped messaging caches.
 * Idempotent: repeated identical payloads preserve object references / no-op writes.
 */
export function applyMessagingIdentityLivePatch(
  viewerUserId: string,
  payload: ProfileAuthorDisplayPayload,
): MessagingIdentityLivePatchResult {
  const viewer = (viewerUserId ?? "").trim();
  const subject = subjectId(payload);
  if (!viewer || !subject) {
    return { changed: false, subjectUserId: subject };
  }

  let changed = false;

  const dmChanged = patchDmConversationParticipantsIdentity(
    viewer,
    subject,
    (m) => patchMessagingParticipantMemberRow(m, payload),
  );
  if (dmChanged) changed = true;

  const groupChanged = patchGroupConversationMemberIdentity(
    viewer,
    subject,
    (m) => patchMessagingParticipantMemberRow(m, payload),
    (p) => patchMessagingGroupMemberPreview(p, payload),
  );
  if (groupChanged) changed = true;

  const inboxChanged = patchDmInboxParticipantIdentityRows(viewer, (row) => {
    let next = patchMessagingInboxDirectRow(row, payload);
    if (
      next.kind === "group" &&
      Array.isArray(next.member_preview) &&
      next.member_preview.length > 0
    ) {
      let previewChanged = false;
      const preview = next.member_preview.map((p) => {
        const patched = patchMessagingInboxMemberPreview(p, payload);
        if (patched !== p) previewChanged = true;
        return patched;
      });
      if (previewChanged) {
        next = next === row ? { ...row, member_preview: preview } : { ...next, member_preview: preview };
      }
    }
    return next;
  });
  if (inboxChanged) changed = true;

  if (changed && payload.profile_photos_included === true) {
    const compact = resolveMessagingIdentityCompact(payload);
    // Authoritative photos path only. Empty face skips prime (Arch-4B already cleared).
    // Thin/metadata events must not re-seed avatar_cache from stale props.
    maybePrimeAfterPatch(
      subject,
      compact.avatar_url ?? null,
      compact.echo_preset_included
        ? (compact.echo_preset ?? null)
        : undefined,
      compact.echo_preset_included === true,
    );
  }

  return { changed, subjectUserId: subject };
}

/** Test helper: patch one ParticipantMemberMeta. */
export function patchMessagingParticipantMeta(
  existing: ParticipantMemberMeta,
  payload: ProfileAuthorDisplayPayload,
): ParticipantMemberMeta {
  return patchMessagingParticipantMemberRow(existing, payload);
}
