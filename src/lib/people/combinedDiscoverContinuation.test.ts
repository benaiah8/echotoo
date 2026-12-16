import { describe, expect, it } from "vitest";
import { isDiscoverPresentedPrefixOfAccepted } from "./discoverStagedPresentation";
import {
  classifyDiscoverIdentityBump,
  combinedDiscoverDeckFilterKey,
  discoverScopeChangeBypassesCache,
  combinedDiscoverReplaceFailure,
  nextCombinedDiscoverContinuation,
  planCombinedDiscoverPageZero,
} from "./combinedDiscoverContinuation";

function row(id: string) {
  return { row: { opportunity_id: id } };
}

function ids(items: { row: { opportunity_id: string } }[]) {
  return items.map((item) => item.row.opportunity_id);
}

describe("combined discover continuation", () => {
  it("classifies initial, account, filter, and scope bumps", () => {
    const base = { userId: "a", filterKey: "", scope: ":city:g2|r0" };
    expect(classifyDiscoverIdentityBump(null, base)).toBe("initial");
    expect(
      classifyDiscoverIdentityBump(base, { ...base, userId: "b" })
    ).toBe("account");
    expect(
      classifyDiscoverIdentityBump(base, { ...base, filterKey: ":from=1" })
    ).toBe("filter");
    expect(
      classifyDiscoverIdentityBump(base, { ...base, scope: ":city:g2|r1" })
    ).toBe("scope");
  });

  it("bypasses cache when only the release epoch changes", () => {
    expect(
      discoverScopeChangeBypassesCache(":city:g2|r0", ":city:g2|r1")
    ).toBe(true);
    expect(
      discoverScopeChangeBypassesCache(":city:g2|r0", ":other:g2|r0")
    ).toBe(false);
    expect(discoverScopeChangeBypassesCache(null, ":city:g2|r0")).toBe(false);
  });

  it("builds the deck filter key the cache writer uses", () => {
    expect(combinedDiscoverDeckFilterKey(":from=1", ":city:g2")).toBe(
      ":from=1:city:g2"
    );
  });

  it("keeps an accepted first page when revalidation is a different population", () => {
    const plan = planCombinedDiscoverPageZero({
      current: [row("a"), row("b")],
      incoming: [row("c"), row("d")],
      continued: false,
      forceReplace: false,
      headLimit: 20,
    });
    expect(plan.action).toBe("keep");
  });

  it("refreshes a first page that is still in order without a continuation tail", () => {
    const plan = planCombinedDiscoverPageZero({
      current: [row("a"), row("b"), row("c")],
      incoming: [row("a"), row("b"), row("c")],
      continued: false,
      forceReplace: false,
      headLimit: 20,
    });
    expect(plan.action).toBe("refresh_head");
    if (plan.action === "refresh_head") {
      expect(ids(plan.items)).toEqual(["a", "b", "c"]);
    }
  });

  it("keeps a continued tail when the refreshed head is reordered", () => {
    const current = ["a", "b", "c", "tail"].map(row);
    const plan = planCombinedDiscoverPageZero({
      current,
      incoming: [row("b"), row("a"), row("c")],
      continued: true,
      forceReplace: false,
      headLimit: 3,
    });
    expect(plan.action).toBe("keep");
  });

  it("refreshes a stable head and keeps the tail and presentation prefix", () => {
    const current = ["a", "b", "c", "tail-1", "tail-2"].map(row);
    const incoming = [row("a"), row("b"), row("c")];
    const plan = planCombinedDiscoverPageZero({
      current,
      incoming,
      continued: true,
      forceReplace: false,
      headLimit: 3,
    });
    expect(plan.action).toBe("refresh_head");
    if (plan.action !== "refresh_head") return;
    expect(ids(plan.items)).toEqual(["a", "b", "c", "tail-1", "tail-2"]);
    const asPresented = (list: { row: { opportunity_id: string } }[]) =>
      list.map((item) => ({ opportunity_id: item.row.opportunity_id }));
    expect(
      isDiscoverPresentedPrefixOfAccepted(
        asPresented(current),
        asPresented(plan.items)
      )
    ).toBe(true);
  });

  it("drops a removed head id without taking the tail cursor", () => {
    const plan = planCombinedDiscoverPageZero({
      current: ["a", "b", "c", "tail"].map(row),
      incoming: [row("a"), row("c")],
      continued: true,
      forceReplace: false,
      headLimit: 3,
    });
    expect(plan.action).toBe("refresh_head");
    if (plan.action === "refresh_head") {
      expect(ids(plan.items)).toEqual(["a", "c", "tail"]);
    }
  });

  it("does not pull a tail id into a refreshed head", () => {
    const plan = planCombinedDiscoverPageZero({
      current: ["a", "b", "c", "tail"].map(row),
      incoming: [row("a"), row("tail")],
      continued: true,
      forceReplace: false,
      headLimit: 3,
    });
    expect(plan.action).toBe("keep");
  });

  it("explicit replace still swaps the whole list", () => {
    const plan = planCombinedDiscoverPageZero({
      current: ["a", "tail"].map(row),
      incoming: [row("z")],
      continued: true,
      forceReplace: true,
      headLimit: 20,
    });
    expect(plan.action).toBe("replace");
    if (plan.action === "replace") expect(ids(plan.items)).toEqual(["z"]);
  });

  it("keeps existing rows when a replacement fails", () => {
    expect(combinedDiscoverReplaceFailure(73)).toBe("keep_rows");
    expect(combinedDiscoverReplaceFailure(0)).toBe("clear_unloaded");
  });

  it("does not treat a no-growth continuation as exhaustion", () => {
    const first = nextCombinedDiscoverContinuation({
      previousCount: 40,
      nextCount: 40,
      hasMore: true,
      retries: 0,
    });
    expect(first.pause).toBe(false);
    expect(first.retries).toBe(1);
    const second = nextCombinedDiscoverContinuation({
      previousCount: 40,
      nextCount: 40,
      hasMore: true,
      retries: first.retries,
    });
    expect(second.pause).toBe(true);
    expect(second.retries).toBe(2);
    expect(
      nextCombinedDiscoverContinuation({
        previousCount: 40,
        nextCount: 40,
        hasMore: false,
        retries: 2,
      }).pause
    ).toBe(false);
    expect(
      nextCombinedDiscoverContinuation({
        previousCount: 40,
        nextCount: 48,
        hasMore: true,
        retries: 2,
      })
    ).toEqual({ retries: 0, pause: false });
  });
});
