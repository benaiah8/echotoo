/**
 * Arch-5A.1D Stage R — bounded remote messaging identity freshness.
 * Sibling to message reconcile. No polling / profiles Realtime / per-avatar fetches.
 */

import type { ConversationMemberRow } from "../api/services/messaging";
import {
  GROUP_IDENTITY_SOFT_MS,
  getGroupConversationIdentity,
  isGroupIdentityStale,
} from "./groupConversationIdentityCache";
import {
  patchMessagingGroupMembersArray,
  patchMessagingOtherProfile,
} from "./messagingIdentityLivePatch";
import type { ProfileAuthorDisplayPayload } from "./profileAuthorSync";

/** Shared soft window — alias of group identity soft TTL (5 minutes). */
export const MESSAGING_IDENTITY_SOFT_MS = GROUP_IDENTITY_SOFT_MS;

export function isMessagingIdentitySoftStale(
  updatedAt: number | null | undefined,
  now: number = Date.now(),
): boolean {
  if (updatedAt == null || !Number.isFinite(updatedAt)) return true;
  return now - updatedAt >= MESSAGING_IDENTITY_SOFT_MS;
}

export function isMessagingIdentitySoftFresh(
  updatedAt: number | null | undefined,
  now: number = Date.now(),
): boolean {
  return !isMessagingIdentitySoftStale(updatedAt, now);
}

/**
 * Gate for starting a Stage R identity refresh (before network).
 * Hidden / loading / inactive / in-flight / soft-fresh → false.
 */
export function shouldStartMessagingIdentityRefresh(args: {
  visible: boolean;
  softStale: boolean;
  inFlight: boolean;
  loading: boolean;
  membershipInactive: boolean;
  hasConversation: boolean;
  hasViewer: boolean;
}): boolean {
  if (!args.visible) return false;
  if (!args.hasConversation || !args.hasViewer) return false;
  if (args.loading || args.membershipInactive) return false;
  if (args.inFlight) return false;
  if (!args.softStale) return false;
  return true;
}

/** Resolve group soft-stale using membersUpdatedAt when present. */
export function resolveGroupIdentitySoftStale(
  viewerUserId: string,
  conversationId: string,
  fallbackUpdatedAt: number | null | undefined,
  now: number = Date.now(),
): boolean {
  const entry = getGroupConversationIdentity(viewerUserId, conversationId);
  if (entry) {
    const stamp =
      typeof entry.membersUpdatedAt === "number"
        ? entry.membersUpdatedAt
        : entry.updatedAt;
    if (typeof stamp === "number") {
      // Prefer explicit soft helper when entry shape matches freshness API.
      if (typeof entry.membersUpdatedAt === "number") {
        return isMessagingIdentitySoftStale(entry.membersUpdatedAt, now);
      }
      return isGroupIdentityStale(entry) || isMessagingIdentitySoftStale(stamp, now);
    }
  }
  return isMessagingIdentitySoftStale(fallbackUpdatedAt, now);
}

export type RemoteProfileIdentityRow = {
  id: string;
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  profile_photos: string[];
  echo_preset: string | null;
};

/**
 * Full profile row → Stage L author payload (photos + echo authoritative).
 */
export function remoteProfileToAuthorPayload(
  profile: RemoteProfileIdentityRow,
): ProfileAuthorDisplayPayload {
  return {
    id: profile.id,
    user_id: profile.user_id,
    username: profile.username ?? null,
    display_name: profile.display_name ?? null,
    avatar_url: profile.avatar_url ?? null,
    echo_preset_included: true,
    echo_preset: profile.echo_preset ?? null,
    profile_photos_included: true,
    profile_photos: Array.isArray(profile.profile_photos)
      ? profile.profile_photos.filter((p): p is string => typeof p === "string")
      : [],
  };
}

/**
 * Incomplete remote profile (missing photos key) → do not infer photo removal.
 */
export function remoteProfileToAuthorPayloadSafe(
  profile: Partial<RemoteProfileIdentityRow> & {
    id: string;
    user_id: string;
  },
): ProfileAuthorDisplayPayload {
  const photosIncluded = Object.prototype.hasOwnProperty.call(
    profile,
    "profile_photos",
  );
  const echoIncluded = Object.prototype.hasOwnProperty.call(
    profile,
    "echo_preset",
  );
  return {
    id: profile.id,
    user_id: profile.user_id,
    username: profile.username ?? null,
    display_name: profile.display_name ?? null,
    avatar_url:
      typeof profile.avatar_url === "string" ? profile.avatar_url : null,
    ...(echoIncluded
      ? {
          echo_preset_included: true as const,
          echo_preset: profile.echo_preset ?? null,
        }
      : { echo_preset_included: false as const }),
    ...(photosIncluded
      ? {
          profile_photos_included: true as const,
          profile_photos: Array.isArray(profile.profile_photos)
            ? profile.profile_photos.filter(
                (p): p is string => typeof p === "string",
              )
            : [],
        }
      : { profile_photos_included: false as const }),
  };
}

/**
 * Merge fetched group members into existing list by user_id.
 * Preserves existing order and membership set (no add/remove).
 * Echo omitted on fetch → preserve; avatar_url from members RPC is compact-authoritative.
 * Unchanged member references preserved.
 */
export function mergeRemoteGroupMemberIdentities(
  existing: ConversationMemberRow[],
  fetched: ConversationMemberRow[],
): ConversationMemberRow[] {
  if (!existing.length || !fetched.length) return existing;
  const byId = new Map(fetched.map((m) => [m.user_id, m]));
  let changed = false;
  const next = existing.map((m) => {
    const f = byId.get(m.user_id);
    if (!f) return m;

    const nextDisplay = f.display_name ?? null;
    const nextUsername = f.username ?? null;
    const nextAvatar = f.avatar_url ?? null;
    const echoIncluded = Object.prototype.hasOwnProperty.call(f, "echo_preset");
    const nextEcho = echoIncluded
      ? (f.echo_preset ?? null)
      : Object.prototype.hasOwnProperty.call(m, "echo_preset")
        ? (m.echo_preset ?? null)
        : undefined;

    const sameEcho =
      !echoIncluded ||
      (Object.prototype.hasOwnProperty.call(m, "echo_preset") &&
        m.echo_preset === nextEcho) ||
      (!Object.prototype.hasOwnProperty.call(m, "echo_preset") &&
        nextEcho === undefined);

    if (
      m.display_name === nextDisplay &&
      m.username === nextUsername &&
      m.avatar_url === nextAvatar &&
      sameEcho
    ) {
      return m;
    }

    const out: ConversationMemberRow = {
      ...m,
      display_name: nextDisplay,
      username: nextUsername,
      avatar_url: nextAvatar,
    };
    if (echoIncluded) {
      out.echo_preset = nextEcho ?? null;
    } else if (Object.prototype.hasOwnProperty.call(m, "echo_preset")) {
      out.echo_preset = m.echo_preset ?? null;
    }
    changed = true;
    return out;
  });
  return changed ? next : existing;
}

export function applyRemoteDmPartnerToOtherProfile<
  T extends {
    user_id: string;
    display_name: string | null;
    username: string | null;
    avatar_url: string | null;
    echo_preset: string | null;
  },
>(existing: T | null, payload: ProfileAuthorDisplayPayload): T | null {
  if (!existing) return existing;
  return patchMessagingOtherProfile(existing, payload);
}

export function applyRemotePayloadToGroupMembers(
  existing: ConversationMemberRow[],
  payload: ProfileAuthorDisplayPayload,
): ConversationMemberRow[] {
  return patchMessagingGroupMembersArray(existing, payload);
}

/** True when a late remote result must be dropped. */
export function shouldIgnoreRemoteIdentityResult(args: {
  generationAtStart: number;
  currentGeneration: number;
  viewerAtStart: string;
  currentViewer: string | null;
  conversationAtStart: string;
  currentConversation: string | null;
  localRevisionAtStart: number;
  currentLocalRevision: number;
}): boolean {
  if (args.generationAtStart !== args.currentGeneration) return true;
  if (!args.currentViewer || args.currentViewer !== args.viewerAtStart) {
    return true;
  }
  if (
    !args.currentConversation ||
    args.currentConversation !== args.conversationAtStart
  ) {
    return true;
  }
  if (args.localRevisionAtStart !== args.currentLocalRevision) return true;
  return false;
}
