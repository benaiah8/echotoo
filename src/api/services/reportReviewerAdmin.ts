import { supabase } from "../../lib/supabaseClient";

export const ADMINISTRATOR_SEARCH_MIN = 2;
export const ADMINISTRATOR_SEARCH_LIMIT = 8;

export type ReportReviewerAdminRow = {
  userId: string;
  username: string | null;
  displayName: string | null;
  canManageReviewers: boolean;
  createdAt: string;
};

export type ReviewerGrantCandidate = {
  userId: string;
  username: string | null;
  displayName: string | null;
};

export type ReviewerGrantResult =
  | { status: "granted" }
  | { status: "already_administrator" };

export type ReviewerRevokeResult =
  | { status: "revoked" }
  | { status: "not_administrator" };

export type ReportReviewerAuditRow = {
  id: string;
  action: "grant" | "revoke";
  actorUserId: string;
  targetUserId: string;
  createdAt: string;
};

export type ReportReviewerAdminErrorCode =
  | "not_authenticated"
  | "not_authorized"
  | "last_administrator"
  | "last_admin_manager"
  | "profile_not_found"
  | "missing_user"
  | "unavailable"
  | "unknown";

export class ReportReviewerAdminError extends Error {
  readonly code: ReportReviewerAdminErrorCode;

  constructor(code: ReportReviewerAdminErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function administratorSearchQuery(raw: string): string | null {
  const query = raw.trim();
  if (query.length < ADMINISTRATOR_SEARCH_MIN) return null;
  return query;
}

export function reportReviewerAdminErrorCode(
  error: unknown
): ReportReviewerAdminErrorCode {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : typeof asRecord(error)?.message === "string"
          ? String(asRecord(error)?.message)
          : "";
  const text = message.toLowerCase();
  if (text.includes("not authenticated")) return "not_authenticated";
  if (text.includes("not authorized") || text.includes("permission denied")) {
    return "not_authorized";
  }
  if (text.includes("last administrator")) return "last_administrator";
  if (text.includes("last admin manager")) return "last_admin_manager";
  if (text.includes("profile not found")) return "profile_not_found";
  if (text.includes("missing user")) return "missing_user";
  if (
    text.includes("could not find the function") ||
    text.includes("schema cache") ||
    text.includes("pgrst202")
  ) {
    return "unavailable";
  }
  return "unknown";
}

function raiseRpc(error: unknown): never {
  const code = reportReviewerAdminErrorCode(error);
  const copy: Record<ReportReviewerAdminErrorCode, string> = {
    not_authenticated: "Sign in to manage administrators.",
    not_authorized: "You don't have permission to manage administrators.",
    last_administrator: "The last administrator can't be removed.",
    last_admin_manager: "The last Admin Manager can't be removed.",
    profile_not_found: "No active account was found for that user.",
    missing_user: "Choose an account before continuing.",
    unavailable: "Admin management is not available yet.",
    unknown: "Couldn't update administrators.",
  };
  throw new ReportReviewerAdminError(code, copy[code]);
}

function rowFromList(raw: unknown): ReportReviewerAdminRow | null {
  const row = asRecord(raw);
  const userId = asText(row?.user_id);
  if (!row || !userId) return null;
  return {
    userId,
    username: asText(row.username),
    displayName: asText(row.display_name),
    canManageReviewers: row.can_manage_reviewers === true,
    createdAt: asText(row.created_at) ?? "",
  };
}

function candidateFromSearch(raw: unknown): ReviewerGrantCandidate | null {
  const row = asRecord(raw);
  const userId = asText(row?.user_id);
  if (!row || !userId) return null;
  return {
    userId,
    username: asText(row.username),
    displayName: asText(row.display_name),
  };
}

export function revokeBlockReason(
  rows: ReadonlyArray<Pick<ReportReviewerAdminRow, "userId" | "canManageReviewers">>,
  targetUserId: string
): "last_administrator" | "last_admin_manager" | null {
  if (rows.length <= 1) return "last_administrator";
  const target = rows.find((row) => row.userId === targetUserId);
  const managers = rows.filter((row) => row.canManageReviewers).length;
  if (target?.canManageReviewers && managers <= 1) return "last_admin_manager";
  return null;
}

export function administratorLabel(input: {
  displayName: string | null;
  username: string | null;
}): string {
  if (input.displayName) return input.displayName;
  if (input.username) return input.username;
  return "Unnamed account";
}

export async function currentUserIsReportReviewerManager(): Promise<boolean> {
  const { data, error } = await supabase.rpc("is_report_reviewer_manager");
  if (error) {
    if (reportReviewerAdminErrorCode(error) === "not_authorized") return false;
    if (reportReviewerAdminErrorCode(error) === "unavailable") return false;
    raiseRpc(error);
  }
  return data === true;
}

export async function listReportReviewers(): Promise<ReportReviewerAdminRow[]> {
  const { data, error } = await supabase.rpc("list_report_reviewers");
  if (error) raiseRpc(error);
  return (Array.isArray(data) ? data : [])
    .map(rowFromList)
    .filter((row): row is ReportReviewerAdminRow => row !== null);
}

export async function searchProfilesForReviewerGrant(
  username: string
): Promise<ReviewerGrantCandidate[]> {
  const query = administratorSearchQuery(username);
  if (!query) return [];
  const { data, error } = await supabase.rpc(
    "search_profiles_for_reviewer_grant",
    { p_username: query }
  );
  if (error) raiseRpc(error);
  return (Array.isArray(data) ? data : [])
    .map(candidateFromSearch)
    .filter((row): row is ReviewerGrantCandidate => row !== null)
    .slice(0, ADMINISTRATOR_SEARCH_LIMIT);
}

export async function grantReportReviewer(
  userId: string
): Promise<ReviewerGrantResult> {
  const { data, error } = await supabase.rpc("grant_report_reviewer", {
    p_user_id: userId,
  });
  if (error) raiseRpc(error);
  const status = asText(asRecord(data)?.status);
  if (status === "already_administrator") return { status };
  if (status === "granted") return { status };
  throw new ReportReviewerAdminError("unknown", "Couldn't update administrators.");
}

export async function revokeReportReviewer(
  userId: string
): Promise<ReviewerRevokeResult> {
  const { data, error } = await supabase.rpc("revoke_report_reviewer", {
    p_user_id: userId,
  });
  if (error) raiseRpc(error);
  const status = asText(asRecord(data)?.status);
  if (status === "revoked" || status === "not_administrator") return { status };
  throw new ReportReviewerAdminError("unknown", "Couldn't update administrators.");
}

export async function listReportReviewerAudit(
  limit = 50
): Promise<ReportReviewerAuditRow[]> {
  const { data, error } = await supabase.rpc("list_report_reviewer_audit", {
    p_limit: limit,
  });
  if (error) raiseRpc(error);
  return (Array.isArray(data) ? data : []).flatMap((raw) => {
    const row = asRecord(raw);
    const id = asText(row?.id);
    const actorUserId = asText(row?.actor_user_id);
    const targetUserId = asText(row?.target_user_id);
    const action = asText(row?.action);
    if (!row || !id || !actorUserId || !targetUserId) return [];
    if (action !== "grant" && action !== "revoke") return [];
    return [
      {
        id,
        action,
        actorUserId,
        targetUserId,
        createdAt: asText(row.created_at) ?? "",
      },
    ];
  });
}
