/**
 * M3B — viewer-scoped conversation participant ID/metadata cache for group headers.
 * No message bodies. Seeded when People/Settings/mutations load members — not on every open.
 * Preserves real per-member joined_at for latest-joined ordering.
 *
 * Arch-5A.1: preserve optional echo_preset through toMeta / round-trip, and prime
 * avatar_cache with the compact resolved face (not raw Google-only URLs).
 */

import type { ConversationMemberRow } from "../api/services/messaging";
import {
  clearGroupConversationIdentityCache,
  removeGroupConversationIdentity,
  setGroupConversationIdentityMembers,
} from "./groupConversationIdentityCache";
import { primeMessagingParticipantAvatarCache } from "./messagingParticipantFacePrime";

export type ParticipantMemberMeta = {
  user_id: string;
  role: string;
  joined_at: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  /**
   * Optional Echo from ConversationMemberRow (M9.3 / Arch-5A.1).
   * Absent = unknown; null = explicit empty; string = preset token.
   */
  echo_preset?: string | null;
};

export type DmConversationParticipantsEntry = {
  conversationId: string;
  members: ParticipantMemberMeta[];
  memberCount: number;
  updatedAt: number;
};

const MAX_CONVERSATIONS = 8;

const store = new Map<string, DmConversationParticipantsEntry>();

function cacheKey(
  viewerUserId: string,
  conversationId: string
): string | null {
  const viewer = (viewerUserId ?? "").trim();
  const id = (conversationId ?? "").trim();
  if (!viewer || !id) return null;
  return `${viewer}:${id}`;
}

function touchOrder(key: string, entry: DmConversationParticipantsEntry) {
  store.delete(key);
  store.set(key, entry);
  while (store.size > MAX_CONVERSATIONS) {
    const oldestKey = store.keys().next().value as string | undefined;
    if (!oldestKey) break;
    store.delete(oldestKey);
  }
}

function toMeta(m: ConversationMemberRow): ParticipantMemberMeta {
  const joined =
    typeof m.joined_at === "string" && m.joined_at.trim()
      ? m.joined_at.trim()
      : "";
  const base: ParticipantMemberMeta = {
    user_id: m.user_id,
    role: typeof m.role === "string" ? m.role : String(m.role ?? "member"),
    joined_at: joined,
    display_name: m.display_name ?? null,
    username: m.username ?? null,
    avatar_url: m.avatar_url ?? null,
  };
  // Preserve omit vs null vs string — same contract as parseConversationMemberRow.
  if (Object.prototype.hasOwnProperty.call(m, "echo_preset")) {
    base.echo_preset =
      typeof m.echo_preset === "string"
        ? m.echo_preset
        : m.echo_preset === null
          ? null
          : null;
  }
  return base;
}

function primeAvatarFromMeta(m: ParticipantMemberMeta) {
  primeMessagingParticipantAvatarCache(m);
}

export function getDmConversationParticipantsCache(
  viewerUserId: string,
  conversationId: string
): DmConversationParticipantsEntry | null {
  const key = cacheKey(viewerUserId, conversationId);
  if (!key) return null;
  return store.get(key) ?? null;
}

/** Convert cache entry to ConversationMemberRow[] for header / People UI. */
export function participantsEntryToMemberRows(
  entry: DmConversationParticipantsEntry
): ConversationMemberRow[] {
  return entry.members.map((m) => {
    const row: ConversationMemberRow = {
      user_id: m.user_id,
      role: m.role,
      joined_at: m.joined_at,
      display_name: m.display_name,
      username: m.username,
      avatar_url: m.avatar_url,
    };
    if (Object.prototype.hasOwnProperty.call(m, "echo_preset")) {
      row.echo_preset = m.echo_preset ?? null;
    }
    return row;
  });
}

export function setDmConversationParticipantsCache(
  viewerUserId: string,
  conversationId: string,
  members: ConversationMemberRow[]
): void {
  const key = cacheKey(viewerUserId, conversationId);
  if (!key) return;
  const metas = members.map(toMeta);
  for (const m of metas) primeAvatarFromMeta(m);
  const entry: DmConversationParticipantsEntry = {
    conversationId: conversationId.trim(),
    members: metas,
    memberCount: metas.length,
    updatedAt: Date.now(),
  };
  touchOrder(key, entry);
  setGroupConversationIdentityMembers(
    viewerUserId,
    conversationId,
    members
  );
}

export function removeDmConversationParticipantsCache(
  viewerUserId: string,
  conversationId: string
): void {
  const key = cacheKey(viewerUserId, conversationId);
  if (!key) return;
  store.delete(key);
  removeGroupConversationIdentity(viewerUserId, conversationId);
}

export function clearDmConversationParticipantsCache(): void {
  store.clear();
  clearGroupConversationIdentityCache();
}

/**
 * Arch-5A.1C: patch matching participant identity in viewer-scoped entries.
 * Preserves unchanged member object references. Does not clear conversations.
 * Does not mirror into group identity (caller owns coordinated identity patch).
 */
export function patchDmConversationParticipantsIdentity(
  viewerUserId: string,
  subjectUserId: string,
  apply: (member: ParticipantMemberMeta) => ParticipantMemberMeta,
): boolean {
  const viewer = (viewerUserId ?? "").trim();
  const subject = (subjectUserId ?? "").trim();
  if (!viewer || !subject) return false;

  const prefix = `${viewer}:`;
  let anyChanged = false;
  for (const [key, entry] of [...store.entries()]) {
    if (!key.startsWith(prefix)) continue;
    let membersChanged = false;
    const members = entry.members.map((m) => {
      if (m.user_id !== subject) return m;
      const next = apply(m);
      if (next !== m) membersChanged = true;
      return next;
    });
    if (!membersChanged) continue;
    anyChanged = true;
    touchOrder(key, {
      ...entry,
      members,
      memberCount: members.length,
      updatedAt: Date.now(),
    });
  }
  return anyChanged;
}

/** Test-only. */
export function __resetDmConversationParticipantsCacheForTests(): void {
  store.clear();
}
