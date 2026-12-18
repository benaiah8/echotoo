import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  authoritativeFeedCountAllowed,
  caughtUpFooterVisible,
  classifyDiscoveryRequestOutcome,
  classifyTransportFailure,
  feedPresentation,
  unwrapOwnedRequest,
  viewerListFromResult,
  viewerMutationWasSuperseded,
} from "./requestOutcome";
import {
  applyBootstrapSession,
  applySessionAuthEvent,
  __resetSessionOwnershipForTests,
} from "./sessionOwnership";

describe("request outcome contract", () => {
  it("keeps a populated page and a confirmed empty page distinct from cancellation", () => {
    const populated = unwrapOwnedRequest({
      data: { items: [{ id: "p1" }], count: 1, countIsAuthoritative: true },
      error: null,
    });
    expect(populated.items).toHaveLength(1);

    const empty = unwrapOwnedRequest({
      data: { items: [], count: 0, countIsAuthoritative: true },
      error: null,
    });
    expect(empty.countIsAuthoritative).toBe(true);
    expect(empty.items).toEqual([]);
  });

  it("throws cancellation, supersession, and a missing body instead of an empty page", () => {
    expect(() =>
      unwrapOwnedRequest({ data: { items: [] }, error: new Error("Aborted") })
    ).toThrow("Aborted");
    expect(() =>
      unwrapOwnedRequest({
        data: { items: [] },
        error: new Error("SessionSuperseded"),
      })
    ).toThrow("SessionSuperseded");
    expect(() => unwrapOwnedRequest({ data: null, error: null })).toThrow(
      "Missing request result"
    );
  });

  it("classifies auth, network, and server failures separately", () => {
    expect(classifyTransportFailure(new Error("Aborted"))).toBe("cancelled");
    expect(classifyTransportFailure(new Error("SessionSuperseded"))).toBe(
      "superseded"
    );
    expect(classifyTransportFailure({ status: 401, message: "jwt" })).toBe(
      "unauthenticated"
    );
    expect(classifyTransportFailure({ status: 403, message: "denied" })).toBe(
      "forbidden"
    );
    expect(classifyTransportFailure(new TypeError("Failed to fetch"))).toBe(
      "network"
    );
    expect(classifyTransportFailure({ status: 500, message: "db" })).toBe(
      "server"
    );
  });

  it("does not present a failure or an unfinished load as a confirmed empty feed", () => {
    expect(
      feedPresentation({
        initialized: true,
        itemCount: 0,
        awaitingInitial: true,
        revalidating: false,
        offline: false,
        confirmedEmpty: false,
        failed: false,
      })
    ).toBe("initial-loading");
    expect(
      feedPresentation({
        initialized: true,
        itemCount: 3,
        awaitingInitial: false,
        revalidating: true,
        offline: false,
        confirmedEmpty: false,
        failed: false,
      })
    ).toBe("revalidating");
    expect(
      feedPresentation({
        initialized: true,
        itemCount: 0,
        awaitingInitial: false,
        revalidating: false,
        offline: true,
        confirmedEmpty: false,
        failed: true,
      })
    ).toBe("offline");
    expect(
      feedPresentation({
        initialized: true,
        itemCount: 0,
        awaitingInitial: false,
        revalidating: false,
        offline: false,
        confirmedEmpty: true,
        failed: false,
      })
    ).toBe("confirmed-empty");
  });

  it("keeps a network failure on cached rows and throws cancellation", () => {
    expect(
      viewerListFromResult(
        { data: null, error: new TypeError("Failed to fetch") },
        [{ id: "cached" }],
      ),
    ).toEqual([{ id: "cached" }]);
    expect(() =>
      viewerListFromResult({ data: null, error: new Error("Aborted") }, []),
    ).toThrow("Aborted");
    expect(() =>
      viewerListFromResult(
        { data: null, error: Object.assign(new Error("no"), { status: 403 }) },
        [{ id: "cached" }],
      ),
    ).toThrow("no");
  });

  it("does not build an empty Home page from an aborted feed request", () => {
    const source = readFileSync(
      join(__dirname, "../api/queries/getPublicFeed.ts"),
      "utf8"
    );
    expect(source).toContain("unwrapOwnedRequest(result)");
    expect(source).not.toContain('responseSource: "abort-fallback"');
  });

  it("does not publish a like or save reconciliation after the session moves", () => {
    __resetSessionOwnershipForTests();
    applyBootstrapSession("user-a");
    const captured = applySessionAuthEvent("TOKEN_REFRESHED", "user-a").generation;
    expect(viewerMutationWasSuperseded(captured)).toBeNull();
    applySessionAuthEvent("SIGNED_IN", "user-b");
    const stale = viewerMutationWasSuperseded(captured);
    expect(stale).toBeInstanceOf(Error);
    expect(stale?.message).toBe("SessionSuperseded");
    __resetSessionOwnershipForTests();
  });
});

describe("closed geographic discovery outcomes", () => {
  const lasVegasGate = {
    status: 403,
    code: "42501",
    message: "international discovery is not active",
  };

  it("keeps a closed Las Vegas page distinct from a genuine empty page", () => {
    expect(
      classifyDiscoveryRequestOutcome({
        error: lasVegasGate,
        rowCount: 0,
        startedGeneration: 3,
        currentGeneration: 3,
      })
    ).toBe("closed-scope");
    expect(authoritativeFeedCountAllowed("closed-scope")).toBe(false);
    expect(
      classifyDiscoveryRequestOutcome({
        error: null,
        rowCount: 0,
        startedGeneration: 3,
        currentGeneration: 3,
      })
    ).toBe("empty");
    expect(authoritativeFeedCountAllowed("empty")).toBe(true);
    expect(authoritativeFeedCountAllowed("data")).toBe(true);
  });

  it("keeps a failed request from replacing valid content with an authoritative zero", () => {
    expect(
      classifyDiscoveryRequestOutcome({
        error: new TypeError("Failed to fetch"),
        rowCount: 0,
        startedGeneration: 2,
        currentGeneration: 2,
      })
    ).toBe("network");
    expect(authoritativeFeedCountAllowed("network")).toBe(false);
    expect(authoritativeFeedCountAllowed("server")).toBe(false);
    expect(authoritativeFeedCountAllowed("forbidden")).toBe(false);
    expect(
      viewerListFromResult(
        { data: null, error: new TypeError("Failed to fetch") },
        [{ id: "addis-post" }]
      )
    ).toEqual([{ id: "addis-post" }]);
  });

  it("treats a late closed-gate response as superseded after returning to Addis", () => {
    expect(
      classifyDiscoveryRequestOutcome({
        error: lasVegasGate,
        rowCount: 0,
        startedGeneration: 1,
        currentGeneration: 2,
      })
    ).toBe("superseded");
    expect(authoritativeFeedCountAllowed("superseded")).toBe(false);
  });

  it("does not treat cancellation or a different 403 as a closed city", () => {
    expect(
      classifyDiscoveryRequestOutcome({
        error: new Error("Aborted"),
        rowCount: 0,
        startedGeneration: 4,
        currentGeneration: 4,
      })
    ).toBe("cancelled");
    expect(
      classifyDiscoveryRequestOutcome({
        error: new Error("Aborted"),
        rowCount: 0,
        startedGeneration: 4,
        currentGeneration: 5,
      })
    ).toBe("superseded");
    expect(authoritativeFeedCountAllowed("cancelled")).toBe(false);
    expect(
      classifyDiscoveryRequestOutcome({
        error: { status: 403, code: "42501", message: "denied" },
        rowCount: 0,
        startedGeneration: 4,
        currentGeneration: 4,
      })
    ).toBe("forbidden");
    expect(
      classifyDiscoveryRequestOutcome({
        error: {
          status: 403,
          code: "42501",
          message: "international publishing is not active",
        },
        rowCount: 0,
        startedGeneration: 4,
        currentGeneration: 4,
      })
    ).toBe("forbidden");
  });

  it("hides the caught-up footer for a closed scope and for an empty list", () => {
    expect(
      caughtUpFooterVisible({ hasMore: false, itemCount: 15, closedScope: true })
    ).toBe(false);
    expect(
      caughtUpFooterVisible({ hasMore: false, itemCount: 0, closedScope: false })
    ).toBe(false);
    expect(
      caughtUpFooterVisible({ hasMore: false, itemCount: 15, closedScope: false })
    ).toBe(true);
  });
});
