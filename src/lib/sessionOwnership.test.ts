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
import { releaseDraftsOnSessionBoundary } from "./drafts";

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

  it("keeps an unowned draft on sign-in and drops another account's draft", () => {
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
    expect(memory.get("draftMeta")).toContain("guest draft");

    memory.set(
      "draftMeta",
      JSON.stringify({ caption: "owned", ownerUserId: "user-a" })
    );
    releaseDraftsOnSessionBoundary({
      nextUserId: "user-b",
      retainUnowned: false,
    });
    expect(memory.has("draftMeta")).toBe(false);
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
});
