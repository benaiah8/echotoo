import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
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
