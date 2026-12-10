import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyBootstrapSession,
  applySessionAuthEvent,
  __resetSessionOwnershipForTests,
} from "./sessionOwnership";
import {
  clearViewerIdentityBinding,
  readBoundViewerProfileId,
  rememberViewerIdentity,
  VIEWER_PROFILE_ID_KEY,
} from "./viewerIdentity";

describe("viewer identity binding", () => {
  const memory = new Map<string, string>();

  beforeEach(() => {
    memory.clear();
    __resetSessionOwnershipForTests();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    __resetSessionOwnershipForTests();
  });

  it("does not treat a stored profile id as the next account", () => {
    applyBootstrapSession("user-a");
    expect(rememberViewerIdentity("user-a", "profile-a")).toBe(true);
    applySessionAuthEvent("SIGNED_IN", "user-b");
    expect(readBoundViewerProfileId("user-b")).toBeNull();
    expect(readBoundViewerProfileId("user-a")).toBe("profile-a");
  });

  it("does not accept a bare profile id that has no auth binding", () => {
    applyBootstrapSession("user-b");
    localStorage.setItem(VIEWER_PROFILE_ID_KEY, "profile-a");
    expect(readBoundViewerProfileId("user-b")).toBeNull();
  });

  it("reuses the binding for the same account after a token refresh", () => {
    applyBootstrapSession("user-a");
    rememberViewerIdentity("user-a", "profile-a");
    applySessionAuthEvent("TOKEN_REFRESHED", "user-a");
    expect(readBoundViewerProfileId("user-a")).toBe("profile-a");
  });

  it("does not publish a previous account's profile into the new session", () => {
    applyBootstrapSession("user-a");
    rememberViewerIdentity("user-a", "profile-a");
    applySessionAuthEvent("SIGNED_IN", "user-b");
    expect(rememberViewerIdentity("user-a", "profile-a")).toBe(false);
    expect(localStorage.getItem(VIEWER_PROFILE_ID_KEY)).toBe("profile-a");
    clearViewerIdentityBinding();
    expect(localStorage.getItem(VIEWER_PROFILE_ID_KEY)).toBeNull();
    expect(rememberViewerIdentity("user-b", "profile-b")).toBe(true);
    expect(readBoundViewerProfileId("user-b")).toBe("profile-b");
  });

  it("keeps a cold-start binding for the same auth user", () => {
    expect(rememberViewerIdentity("user-a", "profile-a")).toBe(true);
    applyBootstrapSession("user-a");
    expect(readBoundViewerProfileId("user-a")).toBe("profile-a");
  });

  it("returns nothing for a guest", () => {
    applyBootstrapSession("user-a");
    rememberViewerIdentity("user-a", "profile-a");
    applySessionAuthEvent("SIGNED_OUT", null);
    expect(readBoundViewerProfileId(null)).toBeNull();
  });
});
