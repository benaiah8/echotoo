import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("admin management UI gate", () => {
  const flags = read("lib/featureFlags.ts");
  const router = read("router/AppRouter.tsx");
  const landing = read("pages/internal/InternalLandingPage.tsx");
  const page = read("pages/internal/AdministratorsPage.tsx");
  const service = read("api/services/reportReviewerAdmin.ts");

  it("enables the page only for local Vite development", () => {
    expect(flags).toContain("import.meta.env.DEV === true");
    expect(flags).toContain('import.meta.env.MODE === "development"');
    expect(flags).toContain("export const ADMIN_MANAGEMENT_ENABLED: boolean =");
    expect(router).toContain(
      "__ECHOTOO_INTERNAL_TOOLS__ && ADMIN_MANAGEMENT_ENABLED"
    );
    expect(router).toContain("AdminManagementDisabledRoute");
    expect(router).toContain("Admin management is turned off.");
    expect(router).not.toContain("reportReviewerAdmin");
    for (const existing of [
      "InternalLandingPage",
      "ReportsReviewPage",
      "AppUpdatesPage",
      "CompanyAnnouncementsPage",
      "CrashReportsPage",
      "UsageAnalyticsPage",
    ]) {
      expect(router).toContain(`page={${existing}}`);
    }
  });

  it("does not call management RPCs from the landing page while the gate is off", () => {
    const effect = landing.slice(landing.indexOf("currentUserIsReportReviewerManager"));
    expect(landing.indexOf("if (!ADMIN_MANAGEMENT_ENABLED || !allowed) return;")).toBeLessThan(
      landing.indexOf("currentUserIsReportReviewerManager()")
    );
    expect(landing).toContain("ADMIN_MANAGEMENT_ENABLED && isAdminManager");
    expect(effect).toContain("currentUserIsReportReviewerManager()");
  });

  it("keeps the administrators page from calling RPCs when the gate is off", () => {
    expect(page.indexOf("if (!ADMIN_MANAGEMENT_ENABLED) return;")).toBeLessThan(
      page.indexOf("currentUserIsReportReviewerManager()")
    );
    const access = page.slice(page.indexOf("const manager = await currentUserIsReportReviewerManager()"));
    expect(access.indexOf("if (!manager)")).toBeLessThan(access.indexOf("await load()"));
    expect(access).toContain('setPhase("denied")');
    expect(page).toContain("Add administrator");
    expect(page).toContain("not an Admin Manager");
    expect(page).toContain("Remove administrator");
    expect(page).toContain("Enter at least two characters.");
    expect(service).toContain(".slice(0, ADMINISTRATOR_SEARCH_LIMIT)");
    expect(page).toContain("They're already an administrator.");
    expect(page).toContain("That person is no longer an administrator.");
    expect(page.toLowerCase()).not.toContain("email");
    expect(service.toLowerCase()).not.toContain("email");
    expect(service).not.toContain("auth.users");
    const search = service
      .replace(/\r\n/g, "\n")
      .slice(service.replace(/\r\n/g, "\n").indexOf("function searchProfilesForReviewerGrant"));
    expect(search.indexOf("if (!query) return [];")).toBeGreaterThan(-1);
    expect(search.indexOf("if (!query) return [];")).toBeLessThan(
      search.indexOf("search_profiles_for_reviewer_grant")
    );
  });
});
