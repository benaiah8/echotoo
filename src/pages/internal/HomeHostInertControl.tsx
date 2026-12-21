/**
 * Diagnostic-only Home child for Real Host — Inert Home.
 * Uses the actual retained Home pane. Does not mount HomePage.
 */

import { useEffect } from "react";
import CapacitorNotchScrim from "../../components/CapacitorNotchScrim";
import {
  HomeInertFeedList,
  HOME_HOST_INERT_PLACEHOLDER_COUNT,
} from "../../sections/home/HomeInertFeedPlaceholder";
import { retainedPaneElement } from "../../lib/tabSwipe";
import {
  getAppliedIsolationMode,
  noteHomeSubsystemAdmission,
} from "../../lib/iosStabilityDiagnostics";
import { captureStructuralGeometry } from "../../lib/structuralScrollControl";

export default function HomeHostInertControl() {
  useEffect(() => {
    const pane = retainedPaneElement("home");
    captureStructuralGeometry({
      root: pane,
      scroller: pane,
      control: getAppliedIsolationMode(),
      chrome: "none",
      retainedPanes: 5,
      placeholders: HOME_HOST_INERT_PLACEHOLDER_COUNT,
      feedScheduling: false,
      boundary: "host_inert",
    });
    noteHomeSubsystemAdmission(pane, "host_inert");
  }, []);

  return (
    <div data-home-host-inert="true">
      <CapacitorNotchScrim />
      <div
        aria-hidden
        style={{ height: "calc(90px + var(--safe-area-top-layout))" }}
      />
      <HomeInertFeedList
        count={HOME_HOST_INERT_PLACEHOLDER_COUNT}
        marker="host-inert"
      />
    </div>
  );
}
