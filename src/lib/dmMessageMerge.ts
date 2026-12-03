/**
 * Pure helpers for DM thread list merge / dedupe (open reconcile + load older).
 * M4.3: in-place edit patches + stale-fetch protection for edited_at.
 */

import type {
  MessageListCursor,
  MessageRow,
} from "../api/services/messaging";

export function messageKey(m: MessageRow): string {
  return m.id || m.client_message_id;
}

/** Milliseconds for edited_at comparison; missing/invalid → 0. */
export function messageEditedAtMs(
  editedAt: string | null | undefined
): number {
  if (!editedAt || typeof editedAt !== "string") return 0;
  const t = Date.parse(editedAt);
  return Number.isFinite(t) ? t : 0;
}

/**
 * Prefer the row with the newer edit. Same/absent edited_at → prefer incoming
 * (list refresh / confirm wins). Never changes sort key (created_at / id).
 */
export function preferMessageRowForMerge(
  existing: MessageRow,
  incoming: MessageRow
): MessageRow {
  const e = messageEditedAtMs(existing.edited_at);
  const i = messageEditedAtMs(incoming.edited_at);
  if (e > i) {
    return {
      ...incoming,
      body: existing.body,
      edited_at: existing.edited_at,
      reply_to_message_id: existing.reply_to_message_id,
      reply_snapshot: existing.reply_snapshot,
      image_expires_at: existing.image_expires_at ?? incoming.image_expires_at,
      image_expired_at: existing.image_expired_at ?? incoming.image_expired_at,
      created_at: existing.created_at,
      id: existing.id || incoming.id,
      client_message_id: existing.client_message_id || incoming.client_message_id,
    };
  }
  return incoming;
}

/**
 * Patch body/edited_at on a matching server id. Cache miss → unchanged list
 * (never append). Preserves reply metadata, images, created_at, order.
 */
export function applyMessageEditToList(
  messages: MessageRow[],
  edited: MessageRow
): { messages: MessageRow[]; patched: boolean } {
  const id = (edited.id ?? "").trim();
  if (!id) return { messages, patched: false };

  let patched = false;
  const next = messages.map((m) => {
    if (m.id !== id) return m;
    patched = true;
    if (messageEditedAtMs(m.edited_at) > messageEditedAtMs(edited.edited_at)) {
      return m;
    }
    return {
      ...m,
      body: edited.body,
      edited_at: edited.edited_at ?? m.edited_at,
    };
  });
  return patched ? { messages: next, patched: true } : { messages, patched: false };
}

/** Prepend older chronological page; skip rows already present by id / client id. */
export function dedupePrepend(
  existing: MessageRow[],
  olderChronological: MessageRow[]
): MessageRow[] {
  const seen = new Set(existing.map(messageKey));
  const toAdd: MessageRow[] = [];
  for (const m of olderChronological) {
    const key = messageKey(m);
    if (seen.has(key)) continue;
    seen.add(key);
    toAdd.push(m);
  }
  return [...toAdd, ...existing];
}

/**
 * Merge newest chronological page into existing list; keep older session pages.
 * Dedupes by server id and client_message_id (via messageKey).
 * M4.3: does not let a stale fetch wipe a newer edited_at body.
 */
export function mergeNewestPage(
  existing: MessageRow[],
  newestChronological: MessageRow[]
): MessageRow[] {
  if (newestChronological.length === 0) return existing;
  const byKey = new Map<string, MessageRow>();
  for (const m of existing) byKey.set(messageKey(m), m);
  for (const m of newestChronological) {
    const key = messageKey(m);
    const prev = byKey.get(key);
    byKey.set(key, prev ? preferMessageRowForMerge(prev, m) : m);
  }
  const merged = Array.from(byKey.values());
  merged.sort((a, b) => {
    const at = Date.parse(a.created_at);
    const bt = Date.parse(b.created_at);
    if (at !== bt) return at - bt;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return merged;
}

export function tipFromMessages(
  messages: MessageRow[]
): MessageListCursor | null {
  if (messages.length === 0) return null;
  const tip = messages[messages.length - 1];
  return { created_at: tip.created_at, id: tip.id };
}
