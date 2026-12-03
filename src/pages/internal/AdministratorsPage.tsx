import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import PrimaryPageContainer from "../../components/container/PrimaryPageContainer";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import {
  administratorLabel,
  administratorSearchQuery,
  currentUserIsReportReviewerManager,
  grantReportReviewer,
  listReportReviewerAudit,
  listReportReviewers,
  ReportReviewerAdminError,
  revokeBlockReason,
  revokeReportReviewer,
  searchProfilesForReviewerGrant,
  type ReportReviewerAdminRow,
  type ReportReviewerAuditRow,
  type ReviewerGrantCandidate,
} from "../../api/services/reportReviewerAdmin";
import { ADMIN_MANAGEMENT_ENABLED } from "../../lib/featureFlags";
import { Paths } from "../../router/Paths";

const sectionClass =
  "rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/90 p-4";
const fieldClass =
  "min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)]";
const buttonClass =
  "min-h-11 rounded-full bg-[var(--brand)] px-4 text-[13px] font-semibold text-[var(--brand-ink)] disabled:opacity-50";

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function feedback(error: unknown, fallback: string): string {
  if (error instanceof ReportReviewerAdminError) return error.message;
  return fallback;
}

export default function AdministratorsPage() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<"checking" | "denied" | "ready" | "error">(
    "checking"
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rows, setRows] = useState<ReportReviewerAdminRow[]>([]);
  const [audit, setAudit] = useState<ReportReviewerAuditRow[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReviewerGrantCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [grantTarget, setGrantTarget] = useState<ReviewerGrantCandidate | null>(
    null
  );
  const [revokeTarget, setRevokeTarget] = useState<ReportReviewerAdminRow | null>(
    null
  );
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setListLoading(true);
    setLoadError(null);
    try {
      const [nextRows, nextAudit] = await Promise.all([
        listReportReviewers(),
        listReportReviewerAudit(50),
      ]);
      setRows(nextRows);
      setAudit(nextAudit);
      setPhase("ready");
    } catch (error) {
      if (
        error instanceof ReportReviewerAdminError &&
        (error.code === "not_authorized" || error.code === "not_authenticated")
      ) {
        setPhase("denied");
        return;
      }
      setLoadError(feedback(error, "Couldn't load administrators."));
      setPhase("error");
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ADMIN_MANAGEMENT_ENABLED) return;
    let cancelled = false;
    (async () => {
      try {
        const manager = await currentUserIsReportReviewerManager();
        if (cancelled) return;
        if (!manager) {
          setPhase("denied");
          return;
        }
        await load();
      } catch (error) {
        if (cancelled) return;
        setLoadError(feedback(error, "Couldn't verify access."));
        setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const labels = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of rows) {
      map.set(row.userId, administratorLabel(row));
    }
    for (const row of results) {
      if (!map.has(row.userId)) map.set(row.userId, administratorLabel(row));
    }
    return map;
  }, [results, rows]);

  const runSearch = async () => {
    const next = administratorSearchQuery(query);
    if (!next) {
      setResults([]);
      setSearched(false);
      setSearchError("Enter at least two characters.");
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      setResults(await searchProfilesForReviewerGrant(next));
      setSearched(true);
    } catch (error) {
      setResults([]);
      setSearchError(feedback(error, "Couldn't search accounts."));
    } finally {
      setSearching(false);
    }
  };

  const confirmGrant = async () => {
    if (!grantTarget) return;
    setBusy(true);
    try {
      const result = await grantReportReviewer(grantTarget.userId);
      if (result.status === "already_administrator") {
        toast.success("They're already an administrator.");
      } else {
        toast.success("Administrator added.");
      }
      setGrantTarget(null);
      await load();
    } catch (error) {
      toast.error(feedback(error, "Couldn't add that administrator."));
    } finally {
      setBusy(false);
    }
  };

  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    setBusy(true);
    try {
      const result = await revokeReportReviewer(revokeTarget.userId);
      if (result.status === "not_administrator") {
        toast.success("That person is no longer an administrator.");
      } else {
        toast.success("Administrator removed.");
      }
      setRevokeTarget(null);
      await load();
    } catch (error) {
      toast.error(feedback(error, "Couldn't remove that administrator."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PrimaryPageContainer back topSafeArea>
      <div className="mx-auto w-full max-w-[720px] px-3 pb-8 pt-4">
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(Paths.internal)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-xs font-semibold text-[var(--text)]/80"
          >
            Back
          </button>
          <h1 className="text-base font-semibold text-[var(--text)]">
            Administrators
          </h1>
        </div>

        {!ADMIN_MANAGEMENT_ENABLED ? (
          <p className="text-sm text-[var(--text)]/70" role="status">
            Admin management is turned off.
          </p>
        ) : phase === "checking" || listLoading ? (
          <p className="text-sm text-[var(--text)]/70" role="status">
            Loading administrators…
          </p>
        ) : phase === "denied" ? (
          <div className={sectionClass} role="status">
            <p className="text-sm text-[var(--text)]/85">
              You don&apos;t have permission to manage administrators.
            </p>
          </div>
        ) : phase === "error" ? (
          <div className={sectionClass} role="alert">
            <p className="text-sm text-[var(--text)]/85">{loadError}</p>
            <button type="button" className={`${buttonClass} mt-3`} onClick={() => void load()}>
              Retry
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <section className={sectionClass} aria-labelledby="current-administrators">
              <h2 id="current-administrators" className="text-sm font-semibold text-[var(--text)]">
                Current administrators
              </h2>
              {rows.length === 0 ? (
                <p className="mt-3 text-sm text-[var(--text)]/70">
                  No administrators are listed.
                </p>
              ) : (
                <ul className="mt-3 flex flex-col gap-2">
                  {rows.map((row) => {
                    const blocked = revokeBlockReason(rows, row.userId);
                    const name = administratorLabel(row);
                    return (
                      <li
                        key={row.userId}
                        className="flex flex-col gap-2 rounded-xl border border-[var(--border)] px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-[var(--text)]">
                            {name}
                          </div>
                          <div className="truncate text-[11px] text-[var(--text)]/55">
                            {row.username ? `@${row.username}` : "No username"}
                            {row.canManageReviewers ? " · Admin Manager" : ""}
                          </div>
                          {blocked ? (
                            <p className="mt-1 text-[11px] text-[var(--text)]/55">
                              {blocked === "last_administrator"
                                ? "The last administrator stays in place."
                                : "The last Admin Manager stays in place."}
                            </p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          className="min-h-11 rounded-full border border-[var(--border)] px-4 text-[13px] font-semibold text-[var(--text)] disabled:opacity-40"
                          disabled={blocked !== null || busy}
                          onClick={() => setRevokeTarget(row)}
                        >
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className={sectionClass} aria-labelledby="add-administrator">
              <h2 id="add-administrator" className="text-sm font-semibold text-[var(--text)]">
                Add administrator
              </h2>
              <p className="mt-1 text-[11px] text-[var(--text)]/55">
                Search by username. Adding someone makes them a regular
                administrator, not an Admin Manager.
              </p>
              <form
                className="mt-3 flex flex-col gap-2 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  void runSearch();
                }}
              >
                <input
                  className={fieldClass}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-label="Username"
                />
                <button type="submit" className={buttonClass} disabled={searching}>
                  {searching ? "Searching…" : "Search"}
                </button>
              </form>
              {searchError ? (
                <p className="mt-2 text-[11px] text-[var(--text)]/70" role="status">
                  {searchError}
                </p>
              ) : null}
              {results.length === 0 && searched && !searchError ? (
                <p className="mt-2 text-[11px] text-[var(--text)]/55">No matching accounts.</p>
              ) : null}
              <ul className="mt-3 flex flex-col gap-2">
                {results.map((row) => (
                  <li
                    key={row.userId}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--border)] px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--text)]">
                        {administratorLabel(row)}
                      </div>
                      <div className="truncate text-[11px] text-[var(--text)]/55">
                        {row.username ? `@${row.username}` : "No username"}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy}
                      onClick={() => setGrantTarget(row)}
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <section className={sectionClass} aria-labelledby="recent-admin-changes">
              <h2 id="recent-admin-changes" className="text-sm font-semibold text-[var(--text)]">
                Recent changes
              </h2>
              {audit.length === 0 ? (
                <p className="mt-3 text-sm text-[var(--text)]/70">No changes yet.</p>
              ) : (
                <ul className="mt-3 flex flex-col gap-2">
                  {audit.map((row) => (
                    <li
                      key={row.id}
                      className="rounded-xl border border-[var(--border)] px-3 py-3 text-[13px] text-[var(--text)]"
                    >
                      <div className="font-semibold">
                        {row.action === "grant" ? "Granted" : "Revoked"}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text)]/65">
                        {labels.get(row.actorUserId) ?? "Account no longer listed"}
                        {" → "}
                        {labels.get(row.targetUserId) ?? "Account no longer listed"}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text)]/45">
                        {formatWhen(row.createdAt)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={grantTarget !== null}
        onClose={() => {
          if (!busy) setGrantTarget(null);
        }}
        onConfirm={confirmGrant}
        isLoading={busy}
        title="Add administrator"
        confirmLabel="Add administrator"
        confirmVariant="primary"
        message={
          grantTarget
            ? `${administratorLabel(grantTarget)} will become a regular administrator. This does not make them an Admin Manager.`
            : ""
        }
      />
      <ConfirmDialog
        open={revokeTarget !== null}
        onClose={() => {
          if (!busy) setRevokeTarget(null);
        }}
        onConfirm={confirmRevoke}
        isLoading={busy}
        title="Remove administrator"
        confirmLabel="Remove"
        confirmVariant="danger"
        message={
          revokeTarget
            ? `Remove ${administratorLabel(revokeTarget)} from administrators?`
            : ""
        }
      />
    </PrimaryPageContainer>
  );
}
