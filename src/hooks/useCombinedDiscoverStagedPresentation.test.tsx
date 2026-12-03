/**
 * @vitest-environment jsdom
 *
 * Phase 4C — Combined staging via Discover hook + Combined flag.
 */
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useDiscoverStagedPresentation } from "./useDiscoverStagedPresentation";
import {
  fromCombinedStagedRows,
  toCombinedStagedRows,
  __setCombinedStagedPresentForTests,
} from "../lib/people/combinedDiscoverStagedPresentation";
import type { CombinedDiscoverItem } from "../lib/people/types";
import { __setDiscoverStagedPresentForTests } from "../lib/people/discoverStagedPresentation";

function event(id: string): CombinedDiscoverItem {
  return {
    kind: "event",
    row: {
      opportunity_id: id,
      source_post_id: `post-${id}`,
      creator_id: "creator-1",
      description: null,
      discoverable_until: "2026-12-01T00:00:00.000Z",
      created_at: "2026-11-01T00:00:00.000Z",
      display_name: "Ada",
      username: "ada",
      avatar_url: null,
      profile_photos: [],
      echo_preset: null,
      expressed_by_me: false,
      duo_match_state: "none",
      duo_commented_by_me: false,
      viewer_has_active_pair_up: false,
      profile_id: null,
      bio: null,
      source_caption: null,
      source_type: "hangout",
      source_created_at: null,
      source_selected_dates: [],
      source_is_recurring: null,
      source_recurrence_days: [],
      is_seen: false,
    },
  };
}

type ProbeApi = {
  presented: CombinedDiscoverItem[];
  stagingActive: boolean;
  acceptedCount: number;
  presentedCount: number;
  setAccepted: (rows: CombinedDiscoverItem[]) => void;
  setVisible: (on: boolean) => void;
  setCancelKey: (key: string) => void;
};

function Probe({
  onReady,
}: {
  onReady: (api: ProbeApi) => void;
}) {
  const [accepted, setAccepted] = useState(() =>
    toCombinedStagedRows([
      event("e1"),
      event("e2"),
      event("e3"),
      event("e4"),
      event("e5"),
    ])
  );
  const [visible, setVisible] = useState(true);
  const [cancelKey, setCancelKey] = useState("combined|0");
  const staged = useDiscoverStagedPresentation({
    isDiscoverScope: true,
    acceptedRows: accepted,
    peopleTabVisible: visible,
    cancelKey,
    stagedFlagEnabled: true,
  });
  onReady({
    presented: fromCombinedStagedRows(staged.presentedRows),
    stagingActive: staged.stagingActive,
    acceptedCount: staged.acceptedCount,
    presentedCount: staged.presentedCount,
    setAccepted: (rows) => setAccepted(toCombinedStagedRows(rows)),
    setVisible,
    setCancelKey,
  });
  return null;
}

async function flushFrames(times = 8) {
  for (let i = 0; i < times; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
    });
  }
}

describe("Combined staged presentation via Discover hook", () => {
  let root: Root;
  let host: HTMLDivElement;
  let api: ProbeApi | null = null;

  beforeEach(() => {
    __setCombinedStagedPresentForTests(true);
    __setDiscoverStagedPresentForTests(false);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    api = null;
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    __setCombinedStagedPresentForTests(null);
    __setDiscoverStagedPresentForTests(null);
  });

  it("reveals a bounded first chunk then catches up without reshuffling ids", async () => {
    await act(async () => {
      root.render(
        createElement(Probe, {
          onReady: (next) => {
            api = next;
          },
        })
      );
    });
    await flushFrames(2);
    expect(api).not.toBeNull();
    expect(api!.acceptedCount).toBe(5);
    expect(api!.presentedCount).toBeGreaterThan(0);
    expect(api!.presentedCount).toBeLessThanOrEqual(5);
    const firstIds = api!.presented.map((row) => row.row.opportunity_id);
    expect(firstIds[0]).toBe("e1");

    await flushFrames(20);
    expect(api!.presentedCount).toBe(5);
    expect(api!.stagingActive).toBe(false);
    expect(api!.presented.map((row) => row.row.opportunity_id)).toEqual([
      "e1",
      "e2",
      "e3",
      "e4",
      "e5",
    ]);
  });

  it("keeps prefix on pagination append and cancels pumps when hidden", async () => {
    await act(async () => {
      root.render(
        createElement(Probe, {
          onReady: (next) => {
            api = next;
          },
        })
      );
    });
    await flushFrames(20);
    expect(api!.presentedCount).toBe(5);

    await act(async () => {
      api!.setAccepted([
        event("e1"),
        event("e2"),
        event("e3"),
        event("e4"),
        event("e5"),
        event("e6"),
        event("e7"),
      ]);
    });
    await flushFrames(2);
    expect(
      api!.presented.map((row) => row.row.opportunity_id).slice(0, 5)
    ).toEqual(["e1", "e2", "e3", "e4", "e5"]);

    await act(async () => {
      api!.setVisible(false);
    });
    await flushFrames(4);
    const afterHide = api!.presentedCount;

    await act(async () => {
      api!.setCancelKey("combined|1");
    });
    await flushFrames(2);
    expect(api!.presentedCount).toBe(0);

    await act(async () => {
      api!.setVisible(true);
    });
    await flushFrames(20);
    expect(api!.presentedCount).toBe(7);
    expect(afterHide).toBeGreaterThanOrEqual(5);
  });
});
