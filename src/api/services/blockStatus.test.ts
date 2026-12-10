import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSession, getUser, from, rpc } = vi.hoisted(() => ({
  getSession: vi.fn(),
  getUser: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => getSession(...args),
      getUser: (...args: unknown[]) => getUser(...args),
    },
    from: (...args: unknown[]) => from(...args),
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));

import {
  BLOCK_STATUS_UNRESOLVED,
  clearAuthCache,
  clientVisibleSocialLinks,
  profileHiddenByUserBlocksForSession,
  readProfileSocialLinks,
} from "./follows";
import { applyBootstrapSession, __resetSessionOwnershipForTests } from "../../lib/sessionOwnership";

const VIEWER = "11111111-1111-4111-8111-111111111111";
const TARGET = "33333333-3333-4333-8333-333333333333";

describe("block status does not fail open", () => {
  const memory = new Map<string, string>();

  beforeEach(() => {
    memory.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
      clear: () => {
        memory.clear();
      },
    });
    __resetSessionOwnershipForTests();
    clearAuthCache();
    applyBootstrapSession(VIEWER);
    getSession.mockResolvedValue({
      data: { session: { user: { id: VIEWER } } },
      error: null,
    });
    getUser.mockResolvedValue({ data: { user: { id: VIEWER } }, error: null });
    rpc.mockReset();
    from.mockReset();
  });

  it("throws when the helper errors instead of reporting not blocked", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "network down", code: "500" } });
    await expect(profileHiddenByUserBlocksForSession(TARGET)).rejects.toThrow(
      BLOCK_STATUS_UNRESOLVED
    );
  });

  it("uses a confirmed visible result", async () => {
    rpc.mockResolvedValue({ data: "visible", error: null });
    await expect(profileHiddenByUserBlocksForSession(TARGET)).resolves.toBe(false);
  });

  it("uses a confirmed hidden result", async () => {
    rpc.mockResolvedValue({ data: "hidden", error: null });
    await expect(profileHiddenByUserBlocksForSession(TARGET)).resolves.toBe(true);
  });

  it("falls back to the legacy helper only when the new function is absent", async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === "viewer_block_status") {
        return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
      }
      return { data: false, error: null };
    });
    await expect(profileHiddenByUserBlocksForSession(TARGET)).resolves.toBe(false);
  });

  it("does not treat a legacy helper error as visible", async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === "viewer_block_status") {
        return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
      }
      return { data: null, error: { message: "permission denied" } };
    });
    await expect(profileHiddenByUserBlocksForSession(TARGET)).rejects.toThrow(
      BLOCK_STATUS_UNRESOLVED
    );
  });

  it("hides raw social links when the projection fails", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "permission denied", code: "42501" } });
    const links = await readProfileSocialLinks({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      is_private: false,
      instagram_url: "https://instagram.com/secret",
      tiktok_url: "secret",
      telegram_url: "secret",
    });
    expect(links).toEqual({ instagram_url: null, tiktok_url: null, telegram_url: null });
  });

  it("keeps the current public-profile rule when the projection function is not installed", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function" },
    });
    const profile = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      is_private: false,
      social_media_public: false,
      instagram_url: "https://instagram.com/public",
      tiktok_url: null,
      telegram_url: null,
    };
    await expect(readProfileSocialLinks(profile)).resolves.toEqual(
      clientVisibleSocialLinks(profile)
    );
  });

  it("returns the owner's links when the projection is missing and sharing is off", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function" },
    });
    const profile = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      user_id: VIEWER,
      is_private: true,
      social_media_public: false,
      instagram_url: "https://instagram.com/owner",
      tiktok_url: null,
      telegram_url: null,
    };
    await expect(readProfileSocialLinks(profile)).resolves.toEqual({
      instagram_url: "https://instagram.com/owner",
      tiktok_url: null,
      telegram_url: null,
    });
  });

  it("hides another private profile's links when the projection is missing", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function" },
    });
    const profile = {
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      user_id: TARGET,
      is_private: true,
      social_media_public: false,
      instagram_url: "https://instagram.com/hidden",
      tiktok_url: null,
      telegram_url: null,
    };
    await expect(readProfileSocialLinks(profile)).resolves.toEqual({
      instagram_url: null,
      tiktok_url: null,
      telegram_url: null,
    });
  });
});
