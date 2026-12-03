import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const onAuthStateChange = vi.fn();
const lookupReviewer = vi.fn();

vi.mock("../lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      onAuthStateChange: (...args: unknown[]) => onAuthStateChange(...args),
    },
  },
}));

vi.mock("../api/services/reportReview", () => ({
  getCurrentUserIsReportReviewer: (...args: unknown[]) =>
    lookupReviewer(...args),
}));

import {
  applyReportReviewerAuthEvent,
  clearReportReviewerCache,
  getReportReviewerCacheForTests,
  resetReportReviewerModuleForTests,
  resolveIsReportReviewer,
} from "./useIsReportReviewer";

type Session = { user: { id: string } } | null;

function sessionOf(userId: string): Session {
  return { user: { id: userId } };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

describe("useIsReportReviewer cache / auth policy", () => {
  beforeEach(() => {
    resetReportReviewerModuleForTests();
    getSession.mockReset();
    lookupReviewer.mockReset();
    onAuthStateChange.mockReset();
    onAuthStateChange.mockImplementation(() => ({
      data: { subscription: { unsubscribe: vi.fn() } },
    }));
  });

  it("dedupes concurrent resolves for the same user into one lookup", async () => {
    const pending = deferred<boolean>();
    getSession.mockResolvedValue({ data: { session: sessionOf("user-a") } });
    lookupReviewer.mockReturnValue(pending.promise);

    const p1 = resolveIsReportReviewer();
    const p2 = resolveIsReportReviewer();
    await flush();
    expect(lookupReviewer).toHaveBeenCalledTimes(1);

    pending.resolve(true);
    await expect(p1).resolves.toBe(true);
    await expect(p2).resolves.toBe(true);
    expect(lookupReviewer).toHaveBeenCalledTimes(1);
    expect(getReportReviewerCacheForTests()).toMatchObject({
      cachedReviewer: true,
      cachedForUserId: "user-a",
    });
  });

  it("does not invalidate a valid same-user cache on INITIAL_SESSION", async () => {
    getSession.mockResolvedValue({ data: { session: sessionOf("user-a") } });
    lookupReviewer.mockResolvedValue(true);

    await resolveIsReportReviewer();
    expect(lookupReviewer).toHaveBeenCalledTimes(1);

    applyReportReviewerAuthEvent("INITIAL_SESSION", sessionOf("user-a"));
    await flush();

    expect(lookupReviewer).toHaveBeenCalledTimes(1);
    expect(getReportReviewerCacheForTests().cachedReviewer).toBe(true);
  });

  it("does not refetch on TOKEN_REFRESHED for unchanged identity", async () => {
    getSession.mockResolvedValue({ data: { session: sessionOf("user-a") } });
    lookupReviewer.mockResolvedValue(false);

    await resolveIsReportReviewer();
    expect(lookupReviewer).toHaveBeenCalledTimes(1);

    applyReportReviewerAuthEvent("TOKEN_REFRESHED", sessionOf("user-a"));
    await flush();

    expect(lookupReviewer).toHaveBeenCalledTimes(1);
  });

  it("remount-style resolve reuses cache without another GET", async () => {
    getSession.mockResolvedValue({ data: { session: sessionOf("user-a") } });
    lookupReviewer.mockResolvedValue(true);

    await resolveIsReportReviewer();
    await resolveIsReportReviewer();
    // Simulates PostMenu/Hangout remount calling resolve again after warm cache.
    applyReportReviewerAuthEvent("INITIAL_SESSION", sessionOf("user-a"));
    await resolveIsReportReviewer();
    await flush();

    expect(lookupReviewer).toHaveBeenCalledTimes(1);
  });

  it("SIGNED_OUT clears reviewer state", async () => {
    getSession.mockResolvedValue({ data: { session: sessionOf("user-a") } });
    lookupReviewer.mockResolvedValue(true);
    await resolveIsReportReviewer();

    applyReportReviewerAuthEvent("SIGNED_OUT", null);
    expect(getReportReviewerCacheForTests()).toMatchObject({
      cachedReviewer: false,
      cachedForUserId: null,
      hasInflight: false,
    });
  });

  it("account A → B triggers a fresh lookup", async () => {
    getSession.mockResolvedValue({ data: { session: sessionOf("user-a") } });
    lookupReviewer.mockResolvedValue(true);
    await resolveIsReportReviewer();
    expect(lookupReviewer).toHaveBeenCalledTimes(1);

    getSession.mockResolvedValue({ data: { session: sessionOf("user-b") } });
    lookupReviewer.mockResolvedValue(false);

    applyReportReviewerAuthEvent("SIGNED_IN", sessionOf("user-b"));
    await flush();

    expect(lookupReviewer).toHaveBeenCalledTimes(2);
    expect(getReportReviewerCacheForTests()).toMatchObject({
      cachedReviewer: false,
      cachedForUserId: "user-b",
    });
  });

  it("a late request for A cannot overwrite B's state", async () => {
    const pendingA = deferred<boolean>();
    getSession.mockResolvedValue({ data: { session: sessionOf("user-a") } });
    lookupReviewer.mockReturnValueOnce(pendingA.promise);

    const pA = resolveIsReportReviewer();
    await flush();
    expect(getReportReviewerCacheForTests().inflightUserId).toBe("user-a");

    clearReportReviewerCache();
    getSession.mockResolvedValue({ data: { session: sessionOf("user-b") } });
    lookupReviewer.mockResolvedValueOnce(true);

    const pB = resolveIsReportReviewer();
    await expect(pB).resolves.toBe(true);
    expect(getReportReviewerCacheForTests()).toMatchObject({
      cachedReviewer: true,
      cachedForUserId: "user-b",
    });

    pendingA.resolve(false);
    await pA;
    await flush();

    expect(getReportReviewerCacheForTests()).toMatchObject({
      cachedReviewer: true,
      cachedForUserId: "user-b",
    });
  });

  it("logged-out users do not query report_reviewers", async () => {
    getSession.mockResolvedValue({ data: { session: null } });

    await expect(resolveIsReportReviewer()).resolves.toBe(false);
    expect(lookupReviewer).not.toHaveBeenCalled();

    applyReportReviewerAuthEvent("INITIAL_SESSION", null);
    await flush();
    expect(lookupReviewer).not.toHaveBeenCalled();
  });

  it("failed lookups stay an error and do not retry-storm until retry", async () => {
    getSession.mockResolvedValue({ data: { session: sessionOf("user-a") } });
    lookupReviewer.mockRejectedValue(new Error("network"));

    await expect(resolveIsReportReviewer()).rejects.toThrow("network");
    expect(lookupReviewer).toHaveBeenCalledTimes(1);
    expect(getReportReviewerCacheForTests()).toMatchObject({
      cachedReviewer: null,
      cachedForUserId: null,
      lookupFailedForUserId: "user-a",
    });

    await expect(resolveIsReportReviewer()).rejects.toThrow(
      "report reviewer lookup failed"
    );
    applyReportReviewerAuthEvent("TOKEN_REFRESHED", sessionOf("user-a"));
    await flush();
    expect(lookupReviewer).toHaveBeenCalledTimes(1);

    const { retryReportReviewerLookup } = await import("./useIsReportReviewer");
    lookupReviewer.mockResolvedValueOnce(true);
    await expect(retryReportReviewerLookup()).resolves.toBe(true);
    expect(lookupReviewer).toHaveBeenCalledTimes(2);
    expect(getReportReviewerCacheForTests()).toMatchObject({
      cachedReviewer: true,
      cachedForUserId: "user-a",
      lookupFailedForUserId: null,
    });
  });
});
