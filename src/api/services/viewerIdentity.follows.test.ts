import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getSession, getUser, from } = vi.hoisted(() => ({
  getSession: vi.fn(),
  getUser: vi.fn(),
  from: vi.fn(),
}));

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      getUser: (...args: unknown[]) => getUser(...args),
    },
    from: (...args: unknown[]) => from(...args),
  },
}));

import { clearAuthCache, getViewerId } from "./follows";
import { requestManager } from "../../lib/requestManager";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
  applySessionAuthEvent,
} from "../../lib/sessionOwnership";
import {
  rememberViewerIdentity,
  VIEWER_PROFILE_ID_KEY,
} from "../../lib/viewerIdentity";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const PROFILE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROFILE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("getViewerId identity ownership", () => {
  const memory = new Map<string, string>();

  beforeEach(() => {
    memory.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    });
    __resetSessionOwnershipForTests();
    clearAuthCache();
    requestManager.cancelAll();
    getSession.mockReset();
    getUser.mockReset();
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    from.mockReset();
  });

  afterEach(() => {
    requestManager.cancelAll();
    clearAuthCache();
    vi.unstubAllGlobals();
    __resetSessionOwnershipForTests();
  });

  it("does not return a stored profile id for a different authenticated user", async () => {
    applyBootstrapSession(USER_B);
    localStorage.setItem(VIEWER_PROFILE_ID_KEY, PROFILE_A);
    getSession.mockResolvedValue({
      data: { session: { user: { id: USER_B } } },
      error: null,
    });
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      maybeSingle: async () => ({
        data: {
          id: PROFILE_B,
          user_id: USER_B,
          username: "b",
          display_name: "B",
          avatar_url: null,
          bio: null,
          xp: 0,
          member_no: 1,
          instagram_url: null,
          tiktok_url: null,
          telegram_url: null,
        },
        error: null,
      }),
    };
    from.mockReturnValue(chain);
    await expect(getViewerId()).resolves.toBe(PROFILE_B);
    expect(localStorage.getItem(VIEWER_PROFILE_ID_KEY)).toBe(PROFILE_B);
  });

  it("reuses a validated binding after restart and token refresh without a profile lookup", async () => {
    applyBootstrapSession(USER_A);
    rememberViewerIdentity(USER_A, PROFILE_A);
    applySessionAuthEvent("TOKEN_REFRESHED", USER_A);
    await expect(getViewerId()).resolves.toBe(PROFILE_A);
    expect(getSession).not.toHaveBeenCalled();
  });

  it("shares one resolution and does not publish it after the account changes", async () => {
    applyBootstrapSession(USER_A);
    let release: (value: unknown) => void = () => {};
    getSession.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const first = getViewerId();
    const second = getViewerId();
    await vi.waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    applySessionAuthEvent("SIGNED_IN", USER_B);
    release({
      data: { session: { user: { id: USER_A } } },
      error: null,
    });
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toBeNull();
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(VIEWER_PROFILE_ID_KEY)).toBeNull();
  });

  it("returns null for a guest even when a previous profile id is stored", async () => {
    applyBootstrapSession(USER_A);
    rememberViewerIdentity(USER_A, PROFILE_A);
    applySessionAuthEvent("SIGNED_OUT", null);
    await expect(getViewerId()).resolves.toBeNull();
    expect(getSession).not.toHaveBeenCalled();
  });
});
