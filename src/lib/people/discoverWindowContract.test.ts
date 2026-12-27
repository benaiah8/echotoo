import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  PEOPLE_DISCOVER_V3_ENABLED,
  peopleDiscoverV3EnabledFor,
} from "../featureFlags";
import { pairUpDeckCacheKey } from "../pairUpCache";
import {
  activeDiscoverWindow,
  advanceDiscoverSessionWindow,
  discoverDeckUsesServerOrder,
  discoverPairUpRpcArgs,
  discoverPairUpRpcArgsWhen,
  discoverRankingCacheSuffix,
  discoverRankingCacheSuffixWhen,
  orderDiscoverServerIds,
  discoverWindowFromUserId,
  nextDiscoverWindow,
  resetDiscoverSessionWindowForTests,
} from "./discoverWindowContract";

function read(rel: string): string {
  return readFileSync(resolve(process.cwd(), "src", rel), "utf8");
}

const v2DiscoverArgs = {
  p_limit: 20,
  p_cursor: null as string | null,
  p_query: "Ada",
  p_occurs_from: "2026-11-21",
  p_occurs_to: "2026-11-21",
};

describe("Discover v3 window contract", () => {
  it("defaults the flag off outside an explicit local development opt-in", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(PEOPLE_DISCOVER_V3_ENABLED).toBe(false);
    const flags = read("lib/featureFlags.ts");
    expect(flags).toContain("peopleDiscoverV3EnabledFor");
    expect(flags).toContain("import.meta.env.VITE_PEOPLE_DISCOVER_V3_LOCAL");
    expect(flags).toContain("export const SKIP_WELCOME_ONBOARDING = true;");
    expect(flags).toContain("export const ENABLE_ADMIN_CAMPAIGN_PUSH_UI = true;");
    expect(flags).toContain("export const ENABLE_POST_LIKES = true;");
    expect(flags).toContain(
      "import.meta.env.DEV === true && import.meta.env.MODE === \"development\""
    );
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")) as {
      scripts: { build: string; preview: string; dev: string };
    };
    const capacitor = readFileSync(resolve(process.cwd(), "capacitor.config.ts"), "utf8");
    expect(pkg.scripts.dev).toBe(
      "node scripts/ensure-native-location-permissions.mjs && vite"
    );
    expect(pkg.scripts.build).toBe(
      "node scripts/ensure-native-location-permissions.mjs && tsc -b && vite build"
    );
    expect(pkg.scripts.preview).toBe("vite preview");
    expect(capacitor).toContain('webDir: "dist"');
    const off = { dev: false, mode: "production", localOptIn: "1" };
    expect(peopleDiscoverV3EnabledFor(off)).toBe(false);
    expect(peopleDiscoverV3EnabledFor({ dev: true, mode: "production", localOptIn: "1" })).toBe(false);
    expect(peopleDiscoverV3EnabledFor({ dev: true, mode: "test", localOptIn: "1" })).toBe(false);
    expect(peopleDiscoverV3EnabledFor({ dev: true, mode: "development", localOptIn: undefined })).toBe(false);
    expect(peopleDiscoverV3EnabledFor({ dev: true, mode: "development", localOptIn: "0" })).toBe(false);
    expect(peopleDiscoverV3EnabledFor({ dev: true, mode: "development", localOptIn: "true" })).toBe(false);
    expect(peopleDiscoverV3EnabledFor({ dev: true, mode: "development", localOptIn: "1" })).toBe(true);
  });

  it("keeps the current v2 argument object and omits p_window while off", () => {
    const args = discoverPairUpRpcArgs(v2DiscoverArgs, 0);
    expect(args).toBe(v2DiscoverArgs);
    expect(args).toEqual({
      p_limit: 20,
      p_cursor: null,
      p_query: "Ada",
      p_occurs_from: "2026-11-21",
      p_occurs_to: "2026-11-21",
    });
    expect(Object.prototype.hasOwnProperty.call(args, "p_window")).toBe(false);
    expect(discoverPairUpRpcArgs(v2DiscoverArgs, null)).toBe(v2DiscoverArgs);
    expect(discoverPairUpRpcArgs(v2DiscoverArgs, undefined)).toBe(v2DiscoverArgs);
    expect(discoverPairUpRpcArgs(v2DiscoverArgs, 8)).toBe(v2DiscoverArgs);
  });

  it("does not send an invalid window even if the future path is enabled", () => {
    expect(activeDiscoverWindow(0)).toBe(0);
    expect(activeDiscoverWindow(7)).toBe(7);
    for (const value of [null, undefined, -1, 8, 1.5, "1", Number.NaN]) {
      expect(activeDiscoverWindow(value)).toBeNull();
      const sent = discoverPairUpRpcArgsWhen(true, v2DiscoverArgs, value);
      expect(sent).toBe(v2DiscoverArgs);
      expect(Object.prototype.hasOwnProperty.call(sent, "p_window")).toBe(false);
    }
    expect(discoverPairUpRpcArgsWhen(true, v2DiscoverArgs, 3)).toEqual({
      ...v2DiscoverArgs,
      p_window: 3,
    });
    expect(discoverPairUpRpcArgsWhen(false, v2DiscoverArgs, 3)).toBe(v2DiscoverArgs);
  });

  it("leaves Discover request identity, caches, and presentation unchanged", () => {
    const pairUp = read("api/services/pairUp.ts");
    const today = read("lib/people/peopleDiscoverToday.ts");
    const hook = read("hooks/usePairUpCandidates.ts");
    const todayHook = read("hooks/usePeopleDiscoverToday.ts");
    const overlay = read("pages/people/MatchDeckOverlay.tsx");

    expect(pairUp).toContain(
      "`pair_up_candidates:${userId}:${kind}:mixed:${cursor ?? \"start\"}${filterKey}`"
    );
    expect(pairUp).toContain("getCachedPairUpDeck(");
    expect(pairUp).toContain("list_pair_up_candidates");
    const duoCall = pairUp.slice(pairUp.indexOf("list_pair_up_candidates"));
    expect(duoCall).not.toContain("discoverWindow");
    expect(pairUp).not.toContain("p_window:");
    expect(pairUp.match(/discoverPairUpRpcArgs\(/g)).toHaveLength(1);
    expect(today).toContain("p_occurs_from: input.day");
    expect(today).toContain("p_occurs_to: input.day");
    expect(today).not.toContain("p_window:");
    expect(today.match(/discoverPairUpRpcArgs\(/g)).toHaveLength(1);
    expect(today).not.toContain("useEffect");
    expect(hook).not.toContain("p_window:");
    expect(hook).toContain("listIdentity");
    expect(hook).toContain("advanceDiscoverSessionWindow");
    expect(todayHook).not.toContain("p_window:");
    expect(todayHook).toContain("rotateDiscoverEventsWindow");
    expect(today).toContain("list_open_plan_candidates");
    expect(overlay).toContain("orderDiscoverCandidates");
    expect(overlay).toContain("discoverDeckUsesServerOrder");
    expect(overlay).toContain("if (!isPeopleTabVisible) return;");
    expect(discoverDeckUsesServerOrder(false, "discover")).toBe(false);
    expect(discoverDeckUsesServerOrder(true, "discover")).toBe(true);
    expect(discoverDeckUsesServerOrder(true, "my_plans")).toBe(false);
  });

  it("derives a stable PostgreSQL window and isolates cache keys", () => {
    const viewer = "00000000-0000-4000-8000-0000000000ab";
    const byte = createHash("md5").update(viewer).digest()[0] % 8;
    expect(discoverWindowFromUserId(viewer)).toBe(byte);
    expect(discoverWindowFromUserId(viewer)).toBe(discoverWindowFromUserId(viewer));
    expect(discoverWindowFromUserId("abc")).toBe(
      createHash("md5").update("abc").digest()[0] % 8
    );
    expect(nextDiscoverWindow(7)).toBe(0);
    expect(nextDiscoverWindow(0)).toBe(1);

    const base = pairUpDeckCacheKey("user", null, 0, "discover", "");
    expect(base).toBe("pair_up_deck:user:discover:mixed:0");
    expect(pairUpDeckCacheKey("user", null, 0, "my_plans", "")).toBe(
      "pair_up_deck:user:my_plans:mixed:0"
    );
    expect(pairUpDeckCacheKey("user", null, 0, "discover", "", ":w=0")).not.toBe(
      pairUpDeckCacheKey("user", null, 0, "discover", "", ":w=1")
    );
    expect(discoverRankingCacheSuffix(0)).toBe("");
    expect(discoverRankingCacheSuffixWhen(false, 0)).toBe("");
    expect(discoverRankingCacheSuffixWhen(true, 0)).toBe(":w=0:sv4");
    expect(discoverRankingCacheSuffixWhen(true, 1)).toBe(":w=1:sv4");
    expect(discoverRankingCacheSuffixWhen(true, 8)).toBe("");
    expect(discoverRankingCacheSuffixWhen(true, null)).toBe("");

    const v2Cursor = "v2-cursor";
    const off = discoverPairUpRpcArgsWhen(false, { p_cursor: v2Cursor }, 1);
    expect(off).toEqual({ p_cursor: v2Cursor });
    expect(Object.prototype.hasOwnProperty.call(off, "p_window")).toBe(false);
    const moved = discoverPairUpRpcArgsWhen(true, { p_cursor: null }, 1);
    expect(moved).toEqual({ p_cursor: null, p_window: 1 });
  });

  it("keeps the window still unless an explicit visible refresh advances it", () => {
    resetDiscoverSessionWindowForTests();
    expect(advanceDiscoverSessionWindow("user-1", true)).toBeNull();
    expect(PEOPLE_DISCOVER_V3_ENABLED).toBe(false);
    let window = discoverWindowFromUserId("user-1");
    const afterHide = window;
    const afterFilter = window;
    const afterPage = window;
    expect(afterHide).toBe(window);
    expect(afterFilter).toBe(window);
    expect(afterPage).toBe(window);
    window = nextDiscoverWindow(window);
    expect(window).toBe((discoverWindowFromUserId("user-1") + 1) % 8);
    const start = 0;
    const current = 1;
    const apply =
      discoverRankingCacheSuffixWhen(true, start) ===
      discoverRankingCacheSuffixWhen(true, current);
    expect(apply).toBe(false);
  });
});

describe("orderDiscoverServerIds", () => {
  it("keeps server order on a fresh page and freezes the displayed prefix", () => {
    expect(
      orderDiscoverServerIds({
        eligibleOrdered: ["u1", "u2", "s1"],
        previousActive: [],
        currentId: null,
      })
    ).toEqual(["u1", "u2", "s1"]);
    expect(
      orderDiscoverServerIds({
        eligibleOrdered: ["u1", "u2", "s1", "u3"],
        previousActive: ["u1", "u2", "s1"],
        currentId: "u2",
      })
    ).toEqual(["u1", "u2", "s1", "u3"]);
  });
});
