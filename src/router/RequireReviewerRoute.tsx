import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useIsReportReviewer } from "../hooks/useIsReportReviewer";
import { appHomePath } from "../lib/webAppRouting";

/**
 * Router gate for /internal pages. Renders children only after a confirmed
 * reviewer lookup. Does not replace RLS or page-level checks.
 */
export function RequireReviewerRoute({ children }: { children: ReactNode }) {
  const { isReportReviewer, loading, error, retry } = useIsReportReviewer();

  if (loading) {
    return (
      <p className="px-4 py-8 text-center text-sm text-[var(--text)]/70" role="status">
        Checking access…
      </p>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-8 text-center" role="alert">
        <p className="text-sm text-[var(--text)]/80">
          Couldn&apos;t verify access. Try again.
        </p>
        <button
          type="button"
          onClick={retry}
          className="min-h-11 rounded-full bg-[var(--brand)] px-4 text-[13px] font-semibold text-[var(--brand-ink)]"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!isReportReviewer) {
    return <Navigate to={appHomePath()} replace />;
  }

  return children;
}
