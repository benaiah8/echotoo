import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
  applySessionAuthEvent,
  commitIfSessionOwns,
  getSessionGeneration,
  getSessionSnapshot,
  sessionStillOwns,
} from "./sessionOwnership";
import { requestManager } from "./requestManager";
import { releaseDraftsOnSessionBoundary, discardAllDrafts } from "./drafts";
import { dataCache } from "./dataCache";

describe("sessionOwnership", () => {
  beforeEach(() => {
    __resetSessionOwnershipForTests();
  });

  it("restores an authenticated session once and ignores a late bootstrap", () => {
    const first = applyBootstrapSession("user-a");
    expect(first.kind).toBe("restore");
    expect(first.phase).toBe("authenticated");
    expect(first.userId).toBe("user-a");
    expect(first.preservesViewerData).toBe(true);
    expect(first.isolatePreviousAccount).toBe(false);
    const generation = first.generation;

    const late = applyBootstrapSession("user-b");
    expect(late.kind).toBe("noop");
    expect(getSessionSnapshot().userId).toBe("user-a");
    expect(getSessionGeneration()).toBe(generation);
  });

  it("starts as guest when restoration has no user", () => {
    const guest = applyBootstrapSession(null);
    expect(guest.kind).toBe("remain_guest");
    expect(guest.phase).toBe("guest");
    expect(guest.userId).toBeNull();
    expect(guest.retainUnownedDrafts).toBe(true);
  });

  it("does not bump or isolate on same-user token refresh", () => {
    applyBootstrapSession("user-a");
    const generation = getSessionGeneration();
    const refreshed = applySessionAuthEvent("TOKEN_REFRESHED", "user-a");
    expect(refreshed.kind).toBe("token_refresh");
    expect(refreshed.preservesViewerData).toBe(true);
    expect(refreshed.isolatePreviousAccount).toBe(false);
    expect(getSessionGeneration()).toBe(generation);
    expect(sessionStillOwns(generation)).toBe(true);
  });

  it("bumps on guest-to-user sign-in and keeps unowned drafts", () => {
    applyBootstrapSession(null);
    const guestGeneration = getSessionGeneration();
    const signedIn = applySessionAuthEvent("SIGNED_IN", "user-a");
    expect(signedIn.kind).toBe("sign_in");
    expect(signedIn.isolatePreviousAccount).toBe(false);
    expect(signedIn.retainUnownedDrafts).toBe(true);
    expect(signedIn.preservesViewerData).toBe(false);
    expect(signedIn.generation).toBeGreaterThan(guestGeneration);
    expect(sessionStillOwns(guestGeneration)).toBe(false);
  });

  it("isolates logout and expiry", () => {
    applyBootstrapSession("user-a");
    const loggedOut = applySessionAuthEvent("SIGNED_OUT", null);
    expect(loggedOut.kind).toBe("logout");
    expect(loggedOut.isolatePreviousAccount).toBe(true);
    expect(loggedOut.phase).toBe("guest");
    expect(loggedOut.retainUnownedDrafts).toBe(false);

    applySessionAuthEvent("SIGNED_IN", "user-a");
    const expired = applySessionAuthEvent("TOKEN_REFRESHED", null);
    expect(expired.kind).toBe("expiry");
    expect(expired.isolatePreviousAccount).toBe(true);
    expect(expired.preservesViewerData).toBe(false);
  });

  it("isolates account A to account B and treats same-user sign-in as reauthentication", () => {
    applyBootstrapSession("user-a");
    const generation = getSessionGeneration();
    const switched = applySessionAuthEvent("SIGNED_IN", "user-b");
    expect(switched.kind).toBe("account_change");
    expect(switched.userId).toBe("user-b");
    expect(switched.isolatePreviousAccount).toBe(true);
    expect(switched.retainUnownedDrafts).toBe(false);
    expect(sessionStillOwns(generation)).toBe(false);

    const again = applySessionAuthEvent("SIGNED_IN", "user-b");
    expect(again.kind).toBe("reauthenticate");
    expect(again.preservesViewerData).toBe(true);
    expect(again.generation).toBe(switched.generation);
  });

  it("drops an obsolete session write and keeps a current one", () => {
    applyBootstrapSession("user-a");
    const stale = getSessionGeneration();
    applySessionAuthEvent("SIGNED_OUT", null);
    const writes: string[] = [];
    expect(commitIfSessionOwns(stale, () => writes.push("stale"))).toBeUndefined();
    expect(
      commitIfSessionOwns(getSessionGeneration(), () => {
        writes.push("current");
        return "ok";
      })
    ).toBe("ok");
    expect(writes).toEqual(["current"]);
  });

  it("returns SessionSuperseded instead of applying a finished request from the previous generation", async () => {
    applyBootstrapSession("user-a");
    let release!: (value: string) => void;
    const pending = requestManager.execute("session-fence", () => {
      return new Promise<string>((resolve) => {
        release = resolve;
      });
    });
    applySessionAuthEvent("SIGNED_OUT", null);
    release("secret");
    const result = await pending;
    expect(result.data).toBeNull();
    expect(result.error).toBeInstanceOf(Error);
    expect((result.error as Error).message).toBe("SessionSuperseded");
    requestManager.cancelAll();
  });

  it("claims a guest draft and parks an owned draft for that account only", () => {
    const memory = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
    });
    memory.set("draftMeta", JSON.stringify({ caption: "guest draft" }));
    releaseDraftsOnSessionBoundary({
      nextUserId: "user-a",
      retainUnowned: true,
    });
    expect(memory.get("draftMeta")).toContain("user-a");
    expect(memory.get("draftMeta")).toContain("guest draft");

    releaseDraftsOnSessionBoundary({
      nextUserId: null,
      retainUnowned: false,
    });
    expect(memory.has("draftMeta")).toBe(false);
    expect(memory.get("echotoo_retained_create_drafts")).toContain("user-a");
    expect(memory.get("echotoo_retained_create_drafts")).toContain("guest draft");

    memory.set("draftMeta", JSON.stringify({ caption: "guest for b" }));
    releaseDraftsOnSessionBoundary({
      nextUserId: "user-b",
      retainUnowned: true,
    });
    expect(memory.get("draftMeta")).toContain("guest for b");
    expect(memory.get("draftMeta")).not.toContain("guest draft");
    expect(memory.get("echotoo_retained_create_drafts")).toContain("user-a");

    memory.delete("draftMeta");
    releaseDraftsOnSessionBoundary({
      nextUserId: "user-a",
      retainUnowned: false,
    });
    expect(memory.get("draftMeta")).toContain("guest draft");
    expect(memory.get("echotoo_retained_create_drafts") ?? "").not.toContain(
      "user-a"
    );
    vi.unstubAllGlobals();
  });

  it("discards an unowned draft on logout and an explicit discard removes a parked draft", () => {
    const memory = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
    });
    memory.set("draftMeta", JSON.stringify({ caption: "legacy" }));
    releaseDraftsOnSessionBoundary({
      nextUserId: null,
      retainUnowned: false,
    });
    expect(memory.has("draftMeta")).toBe(false);
    expect(memory.has("echotoo_retained_create_drafts")).toBe(false);

    memory.set(
      "draftMeta",
      JSON.stringify({ caption: "keep", ownerUserId: "user-a" })
    );
    releaseDraftsOnSessionBoundary({
      nextUserId: null,
      retainUnowned: false,
    });
    expect(memory.get("echotoo_retained_create_drafts")).toContain("keep");
    releaseDraftsOnSessionBoundary({
      nextUserId: "user-a",
      retainUnowned: false,
    });
    expect(memory.get("draftMeta")).toContain("keep");
    discardAllDrafts();
    expect(memory.has("draftMeta")).toBe(false);
    expect(memory.has("echotoo_retained_create_drafts")).toBe(false);
    vi.unstubAllGlobals();
  });

  it("wires App so token refresh can preserve viewer data", () => {
    const app = readFileSync(join(__dirname, "../App.tsx"), "utf8");
    expect(app).toContain("applySessionAuthEvent");
    expect(app).toContain("if (!transition.preservesViewerData)");
    expect(app).toContain('if (event === "SIGNED_OUT" || transition.isolatePreviousAccount)');
    const refresh = app.indexOf("preservesViewerData");
    const clear = app.indexOf("clearAuthCache();");
    expect(refresh).toBeGreaterThan(-1);
    expect(clear).toBeGreaterThan(refresh);
  });

  it("moves A to B to A without a same-user refresh bump, and ignores a late bootstrap", () => {
    applyBootstrapSession("user-a");
    const first = getSessionGeneration();
    const away = applySessionAuthEvent("SIGNED_IN", "user-b");
    expect(away.kind).toBe("account_change");
    const back = applySessionAuthEvent("SIGNED_IN", "user-a");
    expect(back.kind).toBe("account_change");
    expect(back.generation).toBeGreaterThan(away.generation);
    const refreshed = applySessionAuthEvent("TOKEN_REFRESHED", "user-a");
    expect(refreshed.kind).toBe("token_refresh");
    expect(refreshed.generation).toBe(back.generation);
    expect(sessionStillOwns(first)).toBe(false);
    const late = applyBootstrapSession("user-b");
    expect(late.kind).toBe("noop");
    expect(getSessionSnapshot().userId).toBe("user-a");
  });

  it("keeps a same-account feed key stable and does not let a clear drop the current owner", async () => {
    applyBootstrapSession("user-a");
    const before = dataCache.generateFeedKey({
      type: "all",
      viewerProfileId: "profile-a",
    });
    applySessionAuthEvent("TOKEN_REFRESHED", "user-a");
    const afterRefresh = dataCache.generateFeedKey({
      type: "all",
      viewerProfileId: "profile-a",
    });
    expect(afterRefresh).toBe(before);
    expect(before).not.toContain("|sg=");
    dataCache.set(before, [{ id: "old" }], 60_000);
    applySessionAuthEvent("SIGNED_IN", "user-b");
    const currentKey = dataCache.generateFeedKey({
      type: "all",
      viewerProfileId: "profile-b",
    });
    expect(currentKey).not.toBe(before);
    dataCache.set(currentKey, [{ id: "current" }], 60_000);
    await dataCache.clearFeedCache();
    expect(dataCache.get(before)).toBeNull();
    expect(dataCache.get(currentKey)).toEqual([{ id: "current" }]);
    applySessionAuthEvent("SIGNED_IN", "user-a");
    const returnedKey = dataCache.generateFeedKey({
      type: "all",
      viewerProfileId: "profile-a",
    });
    const clearing = dataCache.clearFeedCache();
    dataCache.set(returnedKey, [{ id: "returned" }], 60_000);
    await clearing;
    expect(dataCache.get(currentKey)).toBeNull();
    expect(dataCache.get(returnedKey)).toEqual([{ id: "returned" }]);
    dataCache.delete(returnedKey);
  });

  it("drops a debounced engagement flush from the previous generation", () => {
    const source = readFileSync(
      join(__dirname, "postEngagementRealtime.ts"),
      "utf8"
    );
    expect(source).toContain("if (!sessionStillOwns(capturedGeneration)) return;");
    const cleanup = readFileSync(
      join(__dirname, "sessionIsolation.ts"),
      "utf8"
    );
    expect(cleanup.indexOf("clearMessagesUnreadStore()")).toBeLessThan(
      cleanup.indexOf("dataCache.clearFeedCache()")
    );
    expect(cleanup).not.toContain("import(");
  });
});
