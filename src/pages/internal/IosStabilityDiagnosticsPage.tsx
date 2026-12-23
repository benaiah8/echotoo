import { useCallback, useEffect, useState } from "react";
import { App as CapApp } from "@capacitor/app";
import {
  clearStabilityHistory,
  formatStabilityReport,
  readStabilitySnapshot,
  selectIsolationMode,
  selectReducedInstrumentation,
  type IsolationMode,
} from "../../lib/iosStabilityDiagnostics";
import type { StabilitySnapshot } from "../../plugins/echoStabilityDiagnostics";
import { useNavigate } from "react-router-dom";
import { Paths } from "../../router/Paths";
import { structuralControlLabel } from "../../lib/structuralScrollControl";

const CHECKPOINT =
  typeof __ECHOTOO_SOURCE_CHECKPOINT__ === "string"
    ? __ECHOTOO_SOURCE_CHECKPOINT__
    : "unknown";

const ACTIVE_CONTROLS: Array<[IsolationMode, string]> = [
  ["build-78-reference", "Build 78 Reference"],
  ["normal", "Corrected Baseline"],
  ["static-media-load-states", "Static Media Load States"],
  ["full-media-residency", "Full Media Residency"],
  ["document-scroll-home", "Document Scroll Home"],
];

const PREVIOUS_CONTROLS: Array<[IsolationMode, string]> = [
  ["corrected-feed-media", "Corrected Feed Media"],
  [
    "corrected-feed-media-key-details-simplified",
    "Corrected Feed Media — Key Details Simplified",
  ],
  ["corrected-feed-media-staged-append", "Corrected Feed Media — Staged Append"],
  [
    "corrected-feed-media-bounded-residency",
    "Corrected Feed Media — Bounded Media Residency",
  ],
  ["original-swiper-feed", "Original Swiper Feed"],
  ["progressive-inert", "ProgressiveFeed — Inert Items"],
  ["inert-cards", "Inert Cards"],
  ["flat-posts", "Flat Posts"],
  ["no-swiper", "No Swiper"],
  ["no-key-details-scroller", "No Key Details Scroller"],
  ["minimal-all-off", "Minimal — All Off"],
  ["all-off-inner-scroll", "All Off — Inner Scroll"],
  ["host-inert", "Real Host — Inert Home"],
  ["home-route-inert", "Home Route — Inert Feed"],
  ["minimal", "D Minimal Home"],
  ["minimal-rails-off", "Minimal Rails Off"],
  ["minimal-post-observers-off", "Minimal Post Observers Off"],
  ["minimal-top-bar-off", "Minimal — Top Bar Off"],
  ["bare", "A Bare overflow"],
  ["shell", "B Retained shell"],
  ["chrome", "C Shell with chrome"],
];

export default function IosStabilityDiagnosticsPage() {
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState<StabilitySnapshot | null>(null);
  const [version, setVersion] = useState("unknown");
  const [build, setBuild] = useState("unknown");
  const [status, setStatus] = useState("");

  const reload = useCallback(async () => {
    try {
      const next = await readStabilitySnapshot();
      setSnapshot(next);
    } catch {
      setStatus("Could not read diagnostic history.");
    }
  }, []);

  useEffect(() => {
    void reload();
    void CapApp.getInfo()
      .then((info) => {
        setVersion(info.version || "unknown");
        setBuild(info.build || "unknown");
      })
      .catch(() => {
        setVersion("web");
        setBuild("web");
      });
  }, [reload]);

  const report = snapshot
    ? formatStabilityReport({
        snapshot,
        version,
        build,
        checkpoint: CHECKPOINT,
        device: `${navigator.platform || "unknown"} ${/iPhone|iPad|iPod/.test(navigator.userAgent) ? "ios" : "other"}`,
      })
    : "";

  const copyReport = () => {
    const fallback = () => {
      try {
        const area = document.createElement("textarea");
        area.value = report;
        area.setAttribute("readonly", "true");
        area.style.position = "fixed";
        area.style.left = "-9999px";
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand("copy");
        document.body.removeChild(area);
        setStatus(
          copied
            ? "Diagnostic report copied."
            : "Clipboard copy failed. Select the report text instead.",
        );
      } catch {
        setStatus("Clipboard copy failed. Select the report text instead.");
      }
    };
    if (!navigator.clipboard?.writeText) {
      fallback();
      return;
    }
    void navigator.clipboard
      .writeText(report)
      .then(() => setStatus("Diagnostic report copied."))
      .catch(fallback);
  };

  const applyMode = (mode: IsolationMode) => {
    setStatus(`Applying ${mode}…`);
    void selectIsolationMode(mode).catch(() =>
      setStatus("Could not apply the diagnostic mode."),
    );
  };

  return (
    <div
      className="mx-auto flex min-h-full w-full max-w-[640px] flex-col gap-3 px-4 pt-6 text-[var(--text)]"
      style={{
        paddingBottom:
          "calc(112px + var(--safe-area-bottom-layout, env(safe-area-inset-bottom, 0px)))",
      }}
    >
      <h1 className="text-lg font-semibold">iOS Stability Diagnostics</h1>
      <p className="text-sm text-[var(--text)]/70">
        Temporary TestFlight report. It stays available after a WebView reload.
        Resource modes and structural controls reload this document once. They
        do not switch themselves after a termination.
      </p>
      <p className="text-sm font-medium">
        Applied mode:{" "}
        {structuralControlLabel(
          (snapshot?.appliedControl ||
            snapshot?.appliedMode ||
            "normal") as IsolationMode,
        )}
      </p>
      <p className="text-sm">
        Selected {snapshot?.selectedMode || "normal"}. Applied{" "}
        {snapshot?.appliedMode || "normal"}. Control{" "}
        {structuralControlLabel(
          (snapshot?.appliedControl || snapshot?.appliedMode || "normal") as IsolationMode,
        )}
        .
      </p>
      <button
        type="button"
        className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-medium"
        onClick={copyReport}
      >
        Copy Diagnostic Report
      </button>
      <div className="flex flex-wrap gap-2">
        {ACTIVE_CONTROLS.map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            className="rounded-full border border-[var(--border)] px-3 py-2 text-sm font-medium"
            onClick={() => applyMode(mode)}
          >
            {label}
          </button>
        ))}
      </div>
      <details className="rounded-2xl border border-[var(--border)] p-3">
        <summary className="cursor-pointer text-sm font-medium">
          Previous Experiments
        </summary>
        <div className="mt-3 flex flex-wrap gap-2">
          {PREVIOUS_CONTROLS.map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className="rounded-full border border-[var(--border)] px-3 py-2 text-sm font-medium"
              onClick={() => applyMode(mode)}
            >
              {label}
            </button>
          ))}
        </div>
      </details>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-full border border-[var(--border)] px-3 py-2 text-sm font-medium"
          onClick={() => {
            const next = !(snapshot?.reducedInstrumentation === true);
            void selectReducedInstrumentation(next)
              .then(() => reload())
              .then(() =>
                setStatus(
                  next
                    ? "Reduced instrumentation on."
                    : "Standard instrumentation on.",
                ),
              )
              .catch(() => setStatus("Could not change instrumentation."));
          }}
        >
          {snapshot?.reducedInstrumentation
            ? "Use standard instrumentation"
            : "Use reduced instrumentation"}
        </button>
        {snapshot?.appliedMode === "bare" ||
        snapshot?.appliedMode === "shell" ||
        snapshot?.appliedMode === "chrome" ? (
          <button
            type="button"
            className="rounded-full border border-[var(--border)] px-3 py-2 text-sm font-medium"
            onClick={() => navigate(Paths.iosStabilityStructure)}
          >
            Open active structural control
          </button>
        ) : null}
      </div>
      <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[11px] leading-4">
        {report || "Loading diagnostic history…"}
      </pre>
      <button
        type="button"
        className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-medium"
        onClick={copyReport}
      >
        Copy Diagnostic Report
      </button>
      <button
        type="button"
        className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-medium"
        onClick={() => {
          void clearStabilityHistory()
            .then(() => reload())
            .then(() => setStatus("Diagnostic history cleared."))
            .catch(() => setStatus("Could not clear diagnostic history."));
        }}
      >
        Clear Diagnostic History
      </button>
      {status ? <p className="text-sm">{status}</p> : null}
    </div>
  );
}
