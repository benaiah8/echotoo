import React, { ReactNode, useEffect, useRef } from "react";
import CapacitorNotchScrim from "../CapacitorNotchScrim";
import { ancestorRetainedPaneOwnsScroll } from "../../lib/tabSwipe";

interface Props {
  children: ReactNode;
  hideUI?: boolean; // controls the bottom tab slide-in/out
  back?: boolean;
  /** When true, adds top safe-area padding for pages that start at top (no custom fixed header). */
  topSafeArea?: boolean;
  /**
   * Capacitor only: fixed notch/status-bar scrim (`--gradient-notch-cap` in index.css).
   * Tune layout in `CapacitorNotchScrim.tsx` (`CAPACITOR_NOTCH_SCRIM`).
   */
  capacitorNotchScrim?: boolean;
}

export default function PrimaryPageContainer({
  children,
  hideUI = false,
  topSafeArea = false,
  capacitorNotchScrim = false,
}: Props) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    // Retained panes own their scroll. Resetting the document would compete
    // with pane restoration. Document-scrolled routes still reset the window.
    if (ancestorRetainedPaneOwnsScroll(rootRef.current)) return;
    window.scrollTo(0, 0);
  }, []);

  return (
    <div
      ref={rootRef}
      className="w-full bg-[var(--app-canvas)] text-[var(--text)] min-h-screen flex flex-col"
    >
      {/* Main single column */}
      <div
        className={`w-full app-container flex-1 relative ${
          topSafeArea ? "safe-area-inset-top" : ""
        }`}
        style={{ paddingBottom: "var(--create-actions-total-bottom, 96px)" }}
      >
        {capacitorNotchScrim ? <CapacitorNotchScrim /> : null}
        {children}
      </div>
    </div>
  );
}
