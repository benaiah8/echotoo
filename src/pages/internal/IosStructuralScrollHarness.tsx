import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import CapacitorNotchScrim from "../../components/CapacitorNotchScrim";
import useScrollDirection from "../../hooks/useScrollDirection";
import {
  getAppliedIsolationMode,
  isolationModeReady,
  noteScrollSample,
  onIsolationModeReady,
} from "../../lib/iosStabilityDiagnostics";
import {
  captureStructuralGeometry,
  STRUCTURAL_HEADER_RESERVE_PX,
  STRUCTURAL_PLACEHOLDER_COUNT,
  STRUCTURAL_PLACEHOLDER_HEIGHT_PX,
  STRUCTURAL_RAIL_COUNT,
  structuralControlLabel,
} from "../../lib/structuralScrollControl";
import { Paths } from "../../router/Paths";

const HOME_SCROLL_CHROME_OPTS = {
  hideAfterDownPx: 80,
  showAfterUpPx: 18,
  minScrollYToHide: 100,
  noisePx: 2,
  maxDeltaPerEvent: 22,
};

const RETAINED_TABS = ["home", "people", "create", "messages", "profile"] as const;

function PlaceholderColumn({
  includeRails,
}: {
  includeRails: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 px-3 pb-24 pt-3">
      {Array.from({ length: STRUCTURAL_PLACEHOLDER_COUNT }, (_, index) => (
        <div key={index}>
          {includeRails &&
          index > 0 &&
          index % Math.floor(STRUCTURAL_PLACEHOLDER_COUNT / STRUCTURAL_RAIL_COUNT) ===
            0 ? (
            <div
              data-structural-rail="true"
              className="mb-3 flex gap-2 overflow-x-auto pb-1"
              style={{ WebkitOverflowScrolling: "touch" }}
            >
              {Array.from({ length: 8 }, (_, railIndex) => (
                <div
                  key={railIndex}
                  className="h-24 w-36 shrink-0 rounded-2xl bg-[var(--surface)]"
                />
              ))}
            </div>
          ) : null}
          <div
            data-structural-placeholder="true"
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-sm"
            style={{ minHeight: STRUCTURAL_PLACEHOLDER_HEIGHT_PX }}
          >
            Placeholder {index + 1}
          </div>
        </div>
      ))}
    </div>
  );
}

function StructuralChrome({ hidden }: { hidden: boolean }) {
  const transformClass = hidden
    ? "-translate-y-[110%] scale-[0.98] origin-top"
    : "translate-y-0 scale-100 origin-top";
  return (
    <>
      <CapacitorNotchScrim />
      <div
        className={[
          "fixed left-0 right-0 top-0 z-[30] pointer-events-none",
          transformClass,
        ].join(" ")}
        style={{
          top: 0,
          height: "calc(66px + var(--safe-area-top-layout))",
          width: "100%",
          background: "var(--gradient-from-top)",
          transitionProperty: "transform",
          transitionDuration: hidden ? "620ms" : "340ms",
        }}
      />
      <div
        className={[
          "fixed left-0 right-0 top-0 z-[31] pointer-events-none flex flex-col items-center",
          transformClass,
        ].join(" ")}
        style={{
          paddingTop: "var(--safe-area-top-layout)",
          transitionProperty: "transform, padding-top",
          transitionDuration: hidden ? "620ms, 300ms" : "340ms, 300ms",
        }}
      >
        <div
          className="pointer-events-auto w-full"
          style={{
            transform: "translateZ(0)",
            backfaceVisibility: "hidden",
          }}
        >
          <div
            data-ios-frost=""
            className="flex h-[52px] items-center justify-between bg-[var(--app-canvas)]/80 px-4 backdrop-blur-[var(--glass-blur)]"
          >
            <span className="text-sm font-semibold">Control C chrome</span>
            <span className="text-xs text-[var(--text)]/70">structural</span>
          </div>
        </div>
      </div>
    </>
  );
}

function BareOverflowControl() {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onScroll = () => noteScrollSample(scroller.scrollTop, "bare", "bare");
    scroller.addEventListener("scroll", onScroll, { passive: true });
    captureStructuralGeometry({
      root: rootRef.current,
      scroller,
      control: "bare",
      chrome: "none",
      retainedPanes: 0,
      placeholders: STRUCTURAL_PLACEHOLDER_COUNT,
      feedScheduling: false,
      boundary: "init",
    });
    const onHide = () =>
      captureStructuralGeometry({
        root: rootRef.current,
        scroller,
        control: "bare",
        chrome: "none",
        retainedPanes: 0,
        placeholders: STRUCTURAL_PLACEHOLDER_COUNT,
        feedScheduling: false,
        boundary: "pagehide",
      });
    window.addEventListener("pagehide", onHide);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      data-structural-control="bare"
      className="fixed inset-0 bg-[var(--bg)] text-[var(--text)]"
    >
      <div
        ref={scrollerRef}
        data-structural-scroll-owner="bare-overflow"
        className="h-full w-full"
        style={{
          overflowX: "hidden",
          overflowY: "auto",
          overscrollBehavior: "contain",
          WebkitOverflowScrolling: "touch",
          touchAction: "pan-y",
        }}
      >
        <PlaceholderColumn includeRails={false} />
      </div>
    </div>
  );
}

function RetainedShellControl({ withChrome }: { withChrome: boolean }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const homePaneRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const control = withChrome ? "chrome" : "shell";
  const scrollDir = useScrollDirection({
    ...HOME_SCROLL_CHROME_OPTS,
    enabled: withChrome,
    scrollElement: () => homePaneRef.current,
  });
  const chromeHidden = withChrome && scrollDir === "down";

  useEffect(() => {
    const scroller = homePaneRef.current;
    if (!scroller) return;
    const onScroll = () =>
      noteScrollSample(scroller.scrollTop, control, "home");
    scroller.addEventListener("scroll", onScroll, { passive: true });
    captureStructuralGeometry({
      root: rootRef.current,
      scroller,
      control,
      chrome: withChrome ? "fixed-in-pane" : "reserved-space",
      retainedPanes: RETAINED_TABS.length,
      placeholders: STRUCTURAL_PLACEHOLDER_COUNT,
      feedScheduling: false,
      boundary: "init",
    });
    const onHide = () =>
      captureStructuralGeometry({
        root: rootRef.current,
        scroller,
        control,
        chrome: withChrome ? "fixed-in-pane" : "reserved-space",
        retainedPanes: RETAINED_TABS.length,
        placeholders: STRUCTURAL_PLACEHOLDER_COUNT,
        feedScheduling: false,
        boundary: "pagehide",
      });
    window.addEventListener("pagehide", onHide);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onHide);
    };
  }, [control, withChrome]);

  return (
    <div
      ref={rootRef}
      data-structural-control={control}
      className="fixed inset-0 bg-[var(--bg)] text-[var(--text)]"
    >
      <div
        ref={hostRef}
        data-structural-host="true"
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          background: "var(--bg)",
          touchAction: "pan-y",
        }}
      >
        {RETAINED_TABS.map((tab) => {
          const visible = tab === "home";
          return (
            <div
              key={tab}
              data-tab={tab}
              data-structural-pane={tab}
              ref={tab === "home" ? homePaneRef : undefined}
              style={{
                display: visible ? "block" : "none",
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                minHeight: 0,
                overflowX: "hidden",
                overflowY: "auto",
                overscrollBehavior: "contain",
                WebkitOverflowScrolling: "touch",
                touchAction: "pan-y",
                background: "var(--bg)",
              }}
            >
              {tab === "home" ? (
                <>
                  {withChrome ? (
                    <StructuralChrome hidden={chromeHidden} />
                  ) : (
                    <div
                      data-structural-header-reserve="true"
                      style={{
                        height: `calc(${STRUCTURAL_HEADER_RESERVE_PX}px + var(--safe-area-top-layout))`,
                      }}
                    />
                  )}
                  <PlaceholderColumn includeRails />
                </>
              ) : (
                <div className="px-3 py-6 text-sm text-[var(--text)]/60">
                  Retained {tab} pane
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function IosStructuralScrollHarness() {
  const navigate = useNavigate();
  const [mode, setMode] = useState(getAppliedIsolationMode());
  const [ready, setReady] = useState(isolationModeReady());

  useEffect(() => onIsolationModeReady(() => {
    setMode(getAppliedIsolationMode());
    setReady(true);
  }), []);

  if (!ready) {
    return (
      <div className="px-4 py-6 text-sm text-[var(--text)]">
        Restoring structural control…
      </div>
    );
  }

  if (mode !== "bare" && mode !== "shell" && mode !== "chrome") {
    return (
      <div className="mx-auto flex min-h-full max-w-[640px] flex-col gap-3 px-4 py-6">
        <p className="text-sm">
          No structural control is applied. Open Stability Diagnostics to choose
          A, B, or C.
        </p>
        <button
          type="button"
          className="rounded-full border border-[var(--border)] px-4 py-2 text-sm"
          onClick={() => navigate(Paths.iosStabilityDiagnostics)}
        >
          Stability Diagnostics
        </button>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen">
      {mode === "bare" ? <BareOverflowControl /> : null}
      {mode === "shell" ? <RetainedShellControl withChrome={false} /> : null}
      {mode === "chrome" ? <RetainedShellControl withChrome /> : null}
      <button
        type="button"
        className="fixed bottom-[calc(16px+env(safe-area-inset-bottom,0px))] left-3 z-[10060] rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--text)]"
        onClick={() => navigate(Paths.iosStabilityDiagnostics)}
      >
        {structuralControlLabel(mode)} · Diagnostics
      </button>
    </div>
  );
}
