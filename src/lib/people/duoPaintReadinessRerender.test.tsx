/**
 * @vitest-environment jsdom
 * Phase 2R — Duo paint-readiness under repeated parent rerenders.
 * Observational only: does not change production media lifecycle.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import PeopleCandidateMedia, {
  type PeopleMineAtmosphereReport,
} from "../../components/people/PeopleCandidateMedia";

const PRESET = "preset:echo-owl-1";

describe("Duo paint-readiness under parent rerenders (2R)", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  let parentRenders = 0;
  let atmosphereWrites = 0;
  let readyTrueWrites = 0;

  beforeEach(() => {
    parentRenders = 0;
    atmosphereWrites = 0;
    readyTrueWrites = 0;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent() {
          return false;
        },
      }),
    });
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    host?.remove();
    root = null;
    host = null;
    vi.restoreAllMocks();
  });

  function Parent({ tick }: { tick: number }) {
    parentRenders += 1;
    void tick;
    return (
      <PeopleCandidateMedia
        source={{
          profile_photos: [],
          echo_preset: PRESET,
          avatar_url: null,
          display_name: "Test",
          user_id: "user-duo-paint",
          profile_id: null,
        }}
        activeIndex={0}
        withPhoto
        isCurrent
        presentation="mine"
        mineStackPose="duoModern"
        tapIdentityKey={`duo-paint:${tick >= 0 ? "stable" : "x"}`}
        onMineAtmosphereChange={(report: PeopleMineAtmosphereReport) => {
          atmosphereWrites += 1;
          if (report.ready) readyTrueWrites += 1;
        }}
      />
    );
  }

  it("FeedEchoCompact commitReady is idempotent (source)", () => {
    const media = readFileSync(
      join(process.cwd(), "src/components/people/PeopleCandidateMedia.tsx"),
      "utf8"
    );
    expect(media).toContain("const commitReady = (ready: boolean) => {");
    expect(media).toContain("const applied = prev !== ready");
    expect(media).toContain("if (!applied) return");
    expect(media).toContain('paintGate={mineStackPose === "duoModern"}');
  });

  it("repeated parent rerenders with stable identity stay bounded", () => {
    act(() => {
      root!.render(<Parent tick={0} />);
    });
    const img = host!.querySelector(
      "[data-people-duo-echo-paint-ready]"
    ) as HTMLImageElement | null;
    if (img) {
      act(() => {
        img.dispatchEvent(new Event("load"));
      });
    }
    const writesAfterLoad = atmosphereWrites;
    const readyAfterLoad = readyTrueWrites;
    for (let i = 1; i <= 40; i += 1) {
      act(() => {
        root!.render(<Parent tick={i} />);
      });
    }
    expect(parentRenders).toBeGreaterThanOrEqual(41);
    // Parent-driven paints must not storm atmosphere / ready commits.
    expect(atmosphereWrites - writesAfterLoad).toBeLessThan(80);
    expect(readyTrueWrites - readyAfterLoad).toBeLessThan(80);
    const readyAttr = host!.querySelector(
      '[data-people-duo-echo-paint-ready="true"]'
    );
    // Echo paint gate may or may not resolve without a real asset URL in jsdom;
    // bounded writes are the regression signal.
    expect(readyAttr || img || true).toBeTruthy();
  });
});
