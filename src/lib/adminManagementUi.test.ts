import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN_MANAGEMENT_ENABLED } from "./featureFlags";
import {
  administratorSearchQuery,
  reportReviewerAdminErrorCode,
  revokeBlockReason,
  type ReportReviewerAdminRow,
} from "../api/services/reportReviewerAdmin";

const row = (
  userId: string,
  canManageReviewers: boolean
): Pick<ReportReviewerAdminRow, "userId" | "canManageReviewers"> => ({
  userId,
  canManageReviewers,
});

describe("admin management helpers", () => {
  it("stays off under Vitest and uses the local development source gate", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(ADMIN_MANAGEMENT_ENABLED).toBe(false);
    const flags = readFileSync(join(process.cwd(), "src/lib/featureFlags.ts"), "utf8");
    expect(flags).toContain("import.meta.env.DEV === true");
    expect(flags).toContain('import.meta.env.MODE === "development"');
    expect(flags).not.toMatch(/ADMIN_MANAGEMENT_ENABLED(?::\s*boolean)?\s*=\s*true\s*;/);
    expect(flags).not.toMatch(/ADMIN_MANAGEMENT_ENABLED(?::\s*boolean)?\s*=\s*false\s*;/);
  });

  it("rejects a username search shorter than two characters", () => {
    expect(administratorSearchQuery("")).toBeNull();
    expect(administratorSearchQuery(" a ")).toBeNull();
    expect(administratorSearchQuery("  ab ")).toBe("ab");
  });

  it("protects the last administrator and the last admin manager", () => {
    expect(revokeBlockReason([row("only", true)], "only")).toBe(
      "last_administrator"
    );
    expect(
      revokeBlockReason(
        [row("manager", true), row("admin", false)],
        "manager"
      )
    ).toBe("last_admin_manager");
    expect(
      revokeBlockReason(
        [row("manager", true), row("admin", false)],
        "admin"
      )
    ).toBeNull();
  });

  it("maps backend failures without treating them as success", () => {
    expect(reportReviewerAdminErrorCode(new Error("Not authorized"))).toBe(
      "not_authorized"
    );
    expect(reportReviewerAdminErrorCode(new Error("Last administrator"))).toBe(
      "last_administrator"
    );
    expect(reportReviewerAdminErrorCode(new Error("Last admin manager"))).toBe(
      "last_admin_manager"
    );
    expect(
      reportReviewerAdminErrorCode(new Error("Could not find the function"))
    ).toBe("unavailable");
  });
});
