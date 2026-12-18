// src/api/services/rsvp.ts
// RSVP-related API functions

import { supabase } from "../../lib/supabaseClient";

export interface RSVPUser {
  id: string; // Profile ID
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  /**
   * Compact Echo from get_rsvp_list_with_profiles (Arch-5B.2a).
   * Absent on older/incomplete payloads; null = explicit empty.
   */
  echo_preset?: string | null;
  status: "going" | "maybe" | "not_going";
  created_at: string;
}

export interface RSVPListResult {
  users: RSVPUser[];
  currentUserStatus: string | null;
}

/**
 * Arch-5B.2a: normalize one RPC participant row into RSVPUser.
 * Preserves echo omit vs null when the field is present on the payload.
 */
export function mapRsvpParticipantFromRpc(raw: unknown): RSVPUser | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!id) return null;

  const statusRaw = typeof o.status === "string" ? o.status : "";
  const status: RSVPUser["status"] =
    statusRaw === "going" ||
    statusRaw === "maybe" ||
    statusRaw === "not_going"
      ? statusRaw
      : "going";

  const row: RSVPUser = {
    id,
    username: typeof o.username === "string" ? o.username : null,
    display_name: typeof o.display_name === "string" ? o.display_name : null,
    avatar_url: typeof o.avatar_url === "string" ? o.avatar_url : null,
    status,
    created_at: typeof o.created_at === "string" ? o.created_at : "",
  };

  if (Object.prototype.hasOwnProperty.call(o, "echo_preset")) {
    row.echo_preset =
      typeof o.echo_preset === "string"
        ? o.echo_preset
        : o.echo_preset === null
          ? null
          : null;
  }

  return row;
}

/**
 * [OPTIMIZATION: Phase 3.5] Optimized version using PostgreSQL function
 * Returns RSVP list with all user profiles and current user status in a single query
 * Replaces 3 separate queries (RSVP responses → profiles → current user status)
 */
export async function getRSVPListOptimized(
  postId: string,
  viewerUserId: string | null = null
): Promise<{ data: RSVPListResult | null; error: any }> {
  try {
    console.log("[getRSVPListOptimized] Starting query with params:", {
      postId,
      viewerUserId: viewerUserId ? "[REDACTED]" : null,
    });

    const { data, error } = await supabase.rpc("get_rsvp_list_with_profiles", {
      p_post_id: postId,
      p_viewer_user_id: viewerUserId || null,
    });

    if (error) {
      console.error("[getRSVPListOptimized] RPC error:", error);
      return { data: null, error };
    }

    if (!data) {
      console.warn("[getRSVPListOptimized] No data returned");
      return { data: null, error: { message: "No data returned" } };
    }

    const rawUsers = Array.isArray((data as { users?: unknown }).users)
      ? ((data as { users: unknown[] }).users)
      : [];
    const users: RSVPUser[] = [];
    for (const raw of rawUsers) {
      const mapped = mapRsvpParticipantFromRpc(raw);
      if (mapped) users.push(mapped);
    }

    const result: RSVPListResult = {
      users,
      currentUserStatus:
        typeof (data as { currentUserStatus?: unknown }).currentUserStatus ===
        "string"
          ? (data as { currentUserStatus: string }).currentUserStatus
          : null,
    };

    console.log("[getRSVPListOptimized] Query result:", {
      postId,
      userCount: result.users.length,
      hasCurrentUserStatus: result.currentUserStatus !== null,
      error: null,
    });

    return { data: result, error: null };
  } catch (error: any) {
    console.error("[getRSVPListOptimized] Unexpected error:", error);
    return { data: null, error };
  }
}
