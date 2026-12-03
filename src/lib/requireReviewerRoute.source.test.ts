import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("RequireReviewerRoute", () => {
  const router = read("router/AppRouter.tsx");
  const guard = read("router/RequireReviewerRoute.tsx");
  const service = read("api/services/reportReview.ts");

  it("wraps every internal route and does not mount the page while checking", () => {
    for (const page of [
      "InternalLandingPage",
      "ReportsReviewPage",
      "AppUpdatesPage",
      "CompanyAnnouncementsPage",
      "CrashReportsPage",
      "UsageAnalyticsPage",
    ]) {
      expect(router).toContain(`page={${page}}`);
      expect(router).toContain(`lazy(() => import(`);
    }
    expect(router).toContain("__ECHOTOO_INTERNAL_TOOLS__");
    expect(router).not.toContain(
      'import InternalLandingPage from "../pages/internal/InternalLandingPage"'
    );
    expect(guard).toContain("Checking access…");
    expect(guard).toContain("if (loading)");
    expect(guard).toContain("if (error)");
    expect(guard).toContain("Retry");
    expect(guard).toContain("<Navigate to={appHomePath()} replace />");
    expect(guard.indexOf("if (loading)")).toBeLessThan(guard.indexOf("return children"));
    expect(guard.indexOf("if (error)")).toBeLessThan(guard.indexOf("return children"));
    expect(guard.indexOf("if (!isReportReviewer)")).toBeLessThan(
      guard.indexOf("return children")
    );
  });

  it("lookup errors throw instead of returning a confirmed non-reviewer", () => {
    const body = service.slice(
      service.indexOf("export async function getCurrentUserIsReportReviewer"),
      service.indexOf("export async function listReportsForReview")
    );
    expect(body).toContain("if (!uid) return false;");
    expect(body).toContain("throw error;");
    expect(body).not.toContain("return false;\n  }\n  return !!data");
  });
});
