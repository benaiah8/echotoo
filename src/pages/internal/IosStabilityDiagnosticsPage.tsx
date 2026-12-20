import { useCallback, useEffect, useState } from "react";
import { App as CapApp } from "@capacitor/app";
import {
  clearStabilityHistory,
  formatStabilityReport,
  readStabilitySnapshot,
  selectIsolationMode,
  type IsolationMode,
} from "../../lib/iosStabilityDiagnostics";
import type { StabilitySnapshot } from "../../plugins/echoStabilityDiagnostics";

const CHECKPOINT =
  typeof __ECHOTOO_SOURCE_CHECKPOINT__ === "string"
    ? __ECHOTOO_SOURCE_CHECKPOINT__
    : "unknown";

export default function IosStabilityDiagnosticsPage() {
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

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col gap-3 px-4 py-6 text-[var(--text)]">
      <h1 className="text-lg font-semibold">iOS Stability Diagnostics</h1>
      <p className="text-sm text-[var(--text)]/70">
        Temporary TestFlight report. It stays available after a WebView reload.
        Resource modes reload this document once. They do not switch themselves
        after a termination.
      </p>
      <p className="text-sm">
        Selected {snapshot?.selectedMode || "normal"}. Applied{" "}
        {snapshot?.appliedMode || "normal"}.
      </p>
      <div className="flex flex-wrap gap-2">
        {(["normal", "video", "image", "render"] as IsolationMode[]).map((mode) => (
          <button
            key={mode}
            type="button"
            className="rounded-full border border-[var(--border)] px-3 py-2 text-sm font-medium"
            onClick={() => {
              setStatus(`Applying ${mode}…`);
              void selectIsolationMode(mode).catch(() =>
                setStatus("Could not apply the diagnostic mode."),
              );
            }}
          >
            {mode === "normal" ? "Reset to Normal" : mode}
          </button>
        ))}
      </div>
      <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[11px] leading-4">
        {report || "Loading diagnostic history…"}
      </pre>
      <button
        type="button"
        className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-medium"
        onClick={() => {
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
        }}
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
